import { rack3d, type WineType } from "@cellr/domain";
import type { ExpoWebGLRenderingContext } from "expo-gl";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Scheme } from "../../../ui/theme";
import { labelPaper } from "../../../ui/tokens";
import { WINE_TINT } from "../kinds";
import { slidePose } from "../slide-model";
import { eyeOf, type Orbit } from "./camera";
import { evictionPlan, LABEL_BUDGET, textureBytes } from "./label-cache";
import { labelFit, type LabelPhoto } from "./label-photo";
import {
  GHOST_SHAPE,
  ghostOpacity,
  spotKey,
  type Board,
  type BoardMaterial,
  type RackScene,
  type SceneBottle,
} from "./scene-model";
import type { Pose } from "./showcase";

/** One bottle on its way into its spot (slide-model.ts): `progress` below 0 while it waits for its turn, unseen. */
export interface SlideDraw {
  bottleId: string;
  progress: number;
  /** It starts in the gold of the ghost that was tapped for it. */
  gold: boolean;
}

/**
 * THE 3D PLACE DRAWN WITH THREE.JS on expo-gl's WebGL context. All the numbers come from scene-model.ts and camera.ts;
 * this file only turns them into meshes. Built to stay light on a phone:
 *
 * - one InstancedMesh per bottle shape for the glass, and one for the capsules, coloured per bottle (a 30 by 30 rack
 *   is a handful of draw calls, not 1,800);
 * - one InstancedMesh per kind of board (frame, shelf, back, lip, light strip);
 * - one InstancedMesh for every empty spot's ghost bottle, with one material (its tone an instance colour), and one
 *   small mesh for the ghost that is lit while its sheet is open: a 200-spot place is still a handful of draw calls;
 * - one InstancedMesh for the soft gold glow round every bottle at its best, whatever their number;
 * - a bottle sliding into its spot is its own instance moved and turned: nothing more is drawn for it;
 * - a coarser bottle for a big place (`detail: "light"`), which at that distance looks the same;
 * - no shadows, no post-processing, and one texture only: the label photo of the bottle on display; it draws only when
 *   the view asks (draw-loop.ts).
 *
 * A bottle lies on its side, neck towards the viewer, so from the front its capsule is what shows: the capsule takes
 * the wine type's colour, as the map's dots do, and the glass the colour of real glass for that wine (`rack3d.GLASS`).
 */

const { BOTTLE_LENGTH, STORAGE_LOOK, GLASS, FOV, lathePoints, capsulePoints } = rack3d;

export interface RackRenderer {
  setOrbit: (orbit: Orbit) => void;
  /** The bottle taken out of the rack and where it is now on its way to the display (showcase.ts); null: none. */
  setShowcase: (bottleId: string | null, pose: Pose | null) => void;
  /** Light or dark, with the page's background colour behind the place. */
  setScheme: (scheme: Scheme, background: string) => void;
  /** The gold rings round bottles' spots: the last one taken out, or the ones that are looked for. */
  setRings: (bottleIds: readonly string[]) => void;
  /**
   * Which label each bottle of the place wears now, by its key (label-photo.ts, `labelKey`). A texture kept for any
   * other label (a photo replaced or removed, a bottle gone, another household) is freed at once, and the bottle on
   * display that wore it puts on the drawn label.
   */
  setLabels: (current: ReadonlyMap<string, string>) => void;
  /**
   * The bottle's real label (label-photo.ts), put on the GPU at once, so its file can go straight after. False when it
   * is not that bottle's label now, or the picture did not reach the texture: the drawn label stays.
   */
  setLabel: (key: string, bottleId: string, photo: LabelPhoto) => boolean;
  /** Whether that label is already on the GPU. */
  hasLabel: (key: string) => boolean;
  /** A new reading of the place (a bottle added, moved or taken out). */
  setScene: (scene: RackScene) => void;
  /** The empty spots drawn as ghost bottles (only where a bottle can be added: with a connection). */
  setGhosts: (on: boolean) => void;
  /** The ghost of this spot ("row:col") lit in gold, while its sheet is open; null: none. */
  setGhostLit: (spot: string | null) => void;
  /**
   * The bottles sliding into their spots now (slide-model.ts): each drawn where it is on its way, the one put in a lit
   * ghost's spot going from that gold into its own colours. A bottle no longer in the list is put home as itself.
   */
  setSlides: (slides: readonly SlideDraw[]) => void;
  /** The bottles that glow softly in gold, at their best. */
  setGlow: (bottleIds: ReadonlySet<string>) => void;
  /** How bright the glow is now: 1 its steady light, less while it breathes. */
  setGlowLevel: (level: number) => void;
  /** The view changed size. */
  resize: () => void;
  render: () => void;
  dispose: () => void;
}

/**
 * The website's studio (storage3d/template-scene.tsx, Lighting): a warm key from the upper left, a cool rim from
 * behind, a warm low light from the right, a soft sky, and a warm light inside the place at the top. On a light page
 * the sky is a little brighter. Kept low, as in the owner's recording of the website: the wood reads dark and the
 * warm light at the top stands out.
 */
const SKY: Record<Scheme, number> = { light: 0.55, dark: 0.35 };
/** The warm light inside the place, at the top: the website's warm strip (palette.ts, LIGHT_TONES.warm). */
const INSIDE = "#ffd7a3";
/** The rings round the last bottle taken out, or the ones looked for: the app's gold (ui/tokens, hero.gold). */
const RING = "#e3c285";

const SURFACE: Record<"wood" | "brushed" | "steel", { roughness: number; metalness: number }> = {
  wood: { roughness: 0.82, metalness: 0 },
  brushed: { roughness: 0.5, metalness: 0.35 },
  steel: { roughness: 0.42, metalness: 0.45 },
};

/** Lathe sides and how many points of the profile to keep, per level of detail. */
const DETAIL = {
  full: { segments: 20, every: 1, capsule: 18 },
  light: { segments: 9, every: 2, capsule: 8 },
} as const;

/**
 * A stand-in for the canvas three.js expects: expo-gl gives a WebGL context without a DOM element. Only what the
 * renderer reads is here (its size, and the event methods it calls for a lost context).
 */
function canvasFor(gl: ExpoWebGLRenderingContext) {
  return {
    width: gl.drawingBufferWidth,
    height: gl.drawingBufferHeight,
    clientHeight: gl.drawingBufferHeight,
    style: {},
    addEventListener: () => {},
    removeEventListener: () => {},
    getContext: () => gl,
  } as unknown as HTMLCanvasElement;
}

/** A profile with every `every`-th point kept, the first and last always. */
const thin = (pts: [number, number][], every: number) =>
  every <= 1 ? pts : pts.filter((_, i) => i === 0 || i === pts.length - 1 || i % every === 0);

/** A lathe from a [radius, height] profile, laid on its side with the neck towards +z and its middle at 0. */
function bottleGeometry(profile: [number, number][], segments: number): THREE.BufferGeometry {
  const geometry = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
  geometry.translate(0, -BOTTLE_LENGTH / 2, 0);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

interface Built {
  group: THREE.Group;
  /** The ghost bottles, one instance per empty spot, by spot key; null when the place has no empty spot. */
  ghosts: {
    mesh: THREE.InstancedMesh;
    geometry: THREE.BufferGeometry;
    index: Map<string, { i: number; at: readonly [number, number, number] }>;
  } | null;
  /** Where each bottle is in its shape's meshes. */
  index: Map<
    string,
    { meshes: THREE.InstancedMesh[]; i: number; at: readonly [number, number, number] }
  >;
  bottles: Map<string, SceneBottle>;
  dispose: () => void;
}

/**
 * How dark the inside of a board is at its back, against its front edge (1): the light that falls into a spot from
 * the front dies away towards the back, as the website's rack has it from its shading. Laid on the frame and the
 * shelves as vertex colours, so it costs nothing per frame.
 */
const DEEP = 0.28;

/** A unit box, darker towards its back (-z): what the frame and the shelves are made of. */
function shadedBox(): THREE.BoxGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const position = box.attributes.position!;
  const colours = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    const front = position.getZ(i) + 0.5; // 0 at the back, 1 at the front
    const f = DEEP + (1 - DEEP) * Math.pow(front, 0.75);
    colours.set([f, f, f], i * 3);
  }
  box.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return box;
}

/** The boards that are shaded in depth: the others (the back, the lip, the light strip) are lit evenly. */
const SHADED: ReadonlySet<BoardMaterial> = new Set(["frame", "shelf"]);

function boardMaterial(scene: RackScene, material: BoardMaterial): THREE.Material {
  // a wine cooler (scene.shell) has a cooler's inside, in the colour chosen for its body
  const look = STORAGE_LOOK[scene.shell ? "fridge" : scene.kind];
  switch (material) {
    case "frame":
      if (scene.shell)
        return new THREE.MeshStandardMaterial({
          color: new THREE.Color(scene.shell.tone).multiplyScalar(0.85),
          vertexColors: true,
          ...SURFACE.steel,
        });
      // a step deeper than the tone itself: under the warm lights a walnut otherwise reads orange, not dark wood
      return new THREE.MeshStandardMaterial({
        color: new THREE.Color(look.frame.tone).multiplyScalar(0.78),
        vertexColors: true,
        ...SURFACE[look.frame.material],
      });
    case "shelf":
      // the inside a step darker than the frame, as the light falls into it (the website's palette.ts, shade)
      return new THREE.MeshStandardMaterial({
        color: new THREE.Color(look.shelf.tone).multiplyScalar(0.58),
        vertexColors: true,
        ...SURFACE[look.shelf.material],
      });
    case "back":
      return new THREE.MeshStandardMaterial({ color: look.back, roughness: 0.95, metalness: 0 });
    case "lip":
      return new THREE.MeshStandardMaterial({ color: "#9aa0a6", roughness: 0.35, metalness: 0.6 });
    case "glow":
      return new THREE.MeshBasicMaterial({
        color: scene.shell?.light === "cool" ? "#d4e6f5" : "#ffd49a",
      });
    case "glass":
      // a closed pane: barely there, so the bottles behind it stay in plain sight
      return new THREE.MeshStandardMaterial({
        color: "#dfe8ef",
        roughness: 0.08,
        metalness: 0,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
      });
    case "display":
      return new THREE.MeshBasicMaterial({ color: "#0d0f11" });
    case "stone":
      return new THREE.MeshStandardMaterial({ color: "#8f8a83", roughness: 0.6, metalness: 0 });
  }
}

function build(scene: RackScene): Built {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3();

  // the furniture: one instanced box per kind of board
  const box = new THREE.BoxGeometry(1, 1, 1);
  const shaded = shadedBox();
  geometries.push(box, shaded);
  const byMaterial = new Map<BoardMaterial, Board[]>();
  for (const b of scene.boards)
    byMaterial.set(b.material, [...(byMaterial.get(b.material) ?? []), b]);
  for (const [material, boards] of byMaterial) {
    const mat = boardMaterial(scene, material);
    materials.push(mat);
    const mesh = new THREE.InstancedMesh(SHADED.has(material) ? shaded : box, mat, boards.length);
    boards.forEach((b, i) => {
      m.compose(v.set(...b.at), q, s.set(...b.size));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }

  // the bottles: glass and capsule, one instanced mesh each per shape
  const detail = DETAIL[scene.detail];
  const glass = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.08 });
  const foil = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.32 });
  materials.push(glass, foil);
  const index: Built["index"] = new Map();
  const colour = new THREE.Color();
  const shapes = new Map<rack3d.BottleShape, RackScene["bottles"]>();
  for (const b of scene.bottles) shapes.set(b.shape, [...(shapes.get(b.shape) ?? []), b]);
  for (const [shape, bottles] of shapes) {
    const body = bottleGeometry(thin(lathePoints(shape), detail.every), detail.segments);
    const cap = bottleGeometry(thin(capsulePoints(shape), detail.every), detail.capsule);
    geometries.push(body, cap);
    const bodies = new THREE.InstancedMesh(body, glass, bottles.length);
    const caps = new THREE.InstancedMesh(cap, foil, bottles.length);
    bottles.forEach((b, i) => {
      m.makeTranslation(b.at[0], b.at[1], b.at[2]);
      bodies.setMatrixAt(i, m);
      caps.setMatrixAt(i, m);
      bodies.setColorAt(i, colour.set(GLASS[b.type]));
      caps.setColorAt(i, colour.set(capsuleTint(b.type)));
      index.set(b.bottleId, { meshes: [bodies, caps], i, at: b.at });
    });
    for (const mesh of [bodies, caps]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      group.add(mesh);
    }
  }

  // the empty spots: one see-through Bordeaux outline each, as the website's quick-add placeholders
  let ghosts: Built["ghosts"] = null;
  if (scene.ghosts.length > 0) {
    const geometry = bottleGeometry(
      thin(lathePoints(GHOST_SHAPE), detail.every * 2),
      scene.detail === "full" ? 14 : 8,
    );
    geometry.deleteAttribute("uv");
    const material = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.18,
      metalness: 0,
      transparent: true,
      opacity: ghostOpacity(scene.ghosts.length),
      depthWrite: false,
    });
    geometries.push(geometry);
    materials.push(material);
    const mesh = new THREE.InstancedMesh(geometry, material, scene.ghosts.length);
    const ghostIndex = new Map<string, { i: number; at: readonly [number, number, number] }>();
    scene.ghosts.forEach((g, i) => {
      m.makeTranslation(g.at[0], g.at[1], g.at[2]);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, colour.set(GHOST_REST));
      ghostIndex.set(spotKey(g.row, g.col), { i, at: g.at });
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.visible = false; // until the view says a bottle can be added here (setGhosts)
    group.add(mesh);
    ghosts = { mesh, geometry, index: ghostIndex };
  }

  return {
    group,
    ghosts,
    index,
    bottles: new Map(scene.bottles.map((b) => [b.bottleId, b])),
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const mat of materials) mat.dispose();
      for (const child of group.children) if (child instanceof THREE.InstancedMesh) child.dispose();
    },
  };
}

/** A ghost at rest: pale glass (the website's GHOST_TONES.rest). */
const GHOST_REST = "#efe7d6";
/** The ghost that is tapped, and the gold a bottle put there fills from: the website's chosen tone. */
const GHOST_GOLD = "#e9b955";
/** How much larger the lit ghost is drawn (the website's GHOST_LIFT). */
const GHOST_LIFT = 1.05;
/** The glow of a bottle at its best: the app's gold, a soft shell a little larger than the bottle. */
const GLOW = "#e9b955";
const GLOW_OPACITY = 0.22;
const GLOW_SIZE = 1.1;

/** The capsule in the wine's colour, the map's colour. */
const capsuleTint = (type: WineType) => WINE_TINT[type];

interface Hero {
  bottleId: string;
  group: THREE.Group;
  dispose: () => void;
}

/** Lying in the rack: the upright bottle turned so its neck points at the viewer (as bottleGeometry lays it). */
const LIE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * A label photo on the GPU, the proportions it is worn in and what it takes there. Kept, the newest last, up to
 * LABEL_BUDGET together (label-cache.ts): taking the same few bottles out again costs no new download.
 */
interface Label {
  texture: THREE.Texture;
  aspect: number;
  bytes: number;
}

/**
 * The bottle on display, drawn on its own and finely: upright glass and its capsule, and its label: the real one,
 * from the household's photo, once it is there (label-photo.ts), and until then (or without a photo) a paper label
 * with a band in the wine's colour, so that a turn of the finger can be seen. The name and vintage are in the card.
 */
function heroOf(b: SceneBottle, label: Label | undefined): Hero {
  const group = new THREE.Group();
  const upright = (pts: [number, number][], segments: number) => {
    const g = new THREE.LatheGeometry(
      pts.map(([r, y]) => new THREE.Vector2(r, y)),
      segments,
    );
    g.translate(0, -BOTTLE_LENGTH / 2, 0);
    return g;
  };
  /** A piece of cylinder round the glass, centred on +z: the side that faces the camera on display. */
  const wrap = (w: rack3d.LabelWrap) => {
    const g = new THREE.CylinderGeometry(
      w.radius,
      w.radius,
      w.top - w.bottom,
      48,
      1,
      true,
      w.thetaStart,
      w.thetaLength,
    );
    g.translate(0, (w.bottom + w.top) / 2 - BOTTLE_LENGTH / 2, 0);
    return g;
  };
  const band = rack3d.labelBand(b.shape);
  const tint = WINE_TINT[b.type];
  // drawn with the see-through things, after the veil (opacity 1: nothing of them is see-through), so that the veil
  // darkens the place behind the bottle and not the bottle
  const solid = { transparent: true, opacity: 1 } as const;
  const geometries: THREE.BufferGeometry[] = [
    upright(lathePoints(b.shape), 32),
    upright(capsulePoints(b.shape), 24),
  ];
  const materials: THREE.Material[] = [
    new THREE.MeshStandardMaterial({
      color: GLASS[b.type],
      roughness: 0.16,
      metalness: 0.1,
      ...solid,
    }),
    new THREE.MeshStandardMaterial({ color: tint, roughness: 0.34, metalness: 0.36, ...solid }),
  ];
  if (label) {
    geometries.push(wrap(rack3d.labelWrap(b.shape, label.aspect, "front")));
    // a little light of its own, as the website's label has, so the print reads in the dimmed place
    materials.push(
      new THREE.MeshStandardMaterial({
        map: label.texture,
        emissive: "#ffffff",
        emissiveMap: label.texture,
        emissiveIntensity: 0.16,
        roughness: 0.72,
        metalness: 0,
        ...solid,
      }),
    );
  } else {
    const height = band.to - band.from;
    const paper = { radius: band.radius, thetaStart: -1.25, thetaLength: 2.5 };
    geometries.push(
      wrap({ ...paper, bottom: band.from, top: band.to }),
      wrap({
        ...paper,
        radius: band.radius + 0.003,
        bottom: band.to - height * 0.25,
        top: band.to - height * 0.16,
      }),
    );
    materials.push(
      new THREE.MeshStandardMaterial({
        color: labelPaper.paper,
        roughness: 0.92,
        metalness: 0,
        ...solid,
      }),
      new THREE.MeshStandardMaterial({ color: tint, roughness: 0.6, metalness: 0, ...solid }),
    );
  }
  const meshes = geometries.map((g, i) => {
    const mesh = new THREE.Mesh(g, materials[i]);
    mesh.renderOrder = 2;
    return mesh;
  });
  group.add(...meshes);
  return {
    bottleId: b.bottleId,
    group,
    // the label's texture is the renderer's (kept for the next time)
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

/** The place behind a bottle on display, out of focus: drawn this many times smaller, then softened and enlarged. */
const BLUR_SCALE = 6;

/** The blur's own pass: a square that fills the small picture it is drawn into. */
const PASS_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}
`;

/**
 * A 5 by 5 binomial (Gaussian-like) blur over the small picture, so its enlarged pixels do not show as blocks. Run once
 * into a second small picture each time the place changes behind the bottle, not every frame.
 */
const BLUR_FRAGMENT = `
uniform sampler2D map;
uniform vec2 texel;
varying vec2 vUv;
float weight(int i) {
  return i == 0 ? 6.0 : (i == 1 || i == -1 ? 4.0 : 1.0);
}
void main() {
  vec3 sum = vec3(0.0);
  for (int x = -2; x <= 2; x++) {
    for (int y = -2; y <= 2; y++) {
      sum += weight(x) * weight(y) * texture2D(map, vUv + vec2(float(x), float(y)) * texel).rgb;
    }
  }
  gl_FragColor = vec4(sum / 256.0, 1.0);
}
`;

const SHOW_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** The softened picture laid over the view each frame: one look-up, then the renderer's tone mapping and colours. */
const SHOW_FRAGMENT = `
uniform sampler2D map;
uniform float opacity;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(map, vUv).rgb, opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Sets up three.js on the context and builds the place. Throws when the graphics cannot start (the view then falls
 * back to the map).
 */
export function createRackRenderer(
  gl: ExpoWebGLRenderingContext,
  first: RackScene,
  scheme: Scheme,
  background: string,
): RackRenderer {
  const renderer = new THREE.WebGLRenderer({
    canvas: canvasFor(gl),
    context: gl as unknown as WebGL2RenderingContext,
    antialias: false,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(1);
  renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;

  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    FOV,
    gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight),
    0.1,
    400,
  );
  const hemi = new THREE.HemisphereLight("#fff3e2", "#2b1d16", SKY[scheme]);
  const key = new THREE.DirectionalLight("#fff5ea", 1.5);
  key.position.set(-7, 10, 12);
  const rim = new THREE.DirectionalLight("#dfe8ff", 0.9);
  rim.position.set(8, 3, -6);
  // the website's warm low light, softer: without the website's shading inside the place it would light the boards
  // too evenly
  const low = new THREE.PointLight("#ffc394", 10, 40, 2);
  low.position.set(6, -3, 9);
  const inside = new THREE.PointLight(INSIDE, 0, 6, 1.6);
  world.add(hemi, key, rim, low, inside);

  // A room mirrored in the glass and the metal, as on the website, where the phone can draw it (it needs a
  // floating-point picture to draw into); without it the lights above still give the place its shape.
  // A failure halfway leaves the renderer drawing into the generator's own target: it is pointed back at the view.
  let room: THREE.Texture | null = null;
  const ext = renderer.extensions;
  if (ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float")) {
    let pmrem: THREE.PMREMGenerator | null = null;
    let studio: RoomEnvironment | null = null;
    try {
      pmrem = new THREE.PMREMGenerator(renderer);
      studio = new RoomEnvironment();
      room = pmrem.fromScene(studio, 0.04).texture;
      world.environment = room;
      world.environmentIntensity = 0.65;
    } catch {
      room?.dispose();
      room = null;
      world.environment = null;
      renderer.setRenderTarget(null);
    } finally {
      studio?.dispose();
      pmrem?.dispose();
    }
  }

  // Behind a bottle on display the place goes dark, as the website's does: a veil just in front of the camera.
  const veilMaterial = new THREE.MeshBasicMaterial({
    color: "#000000",
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: false,
  });
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), veilMaterial);
  veil.position.set(0, 0, -0.2);
  veil.renderOrder = 1;
  veil.visible = false;
  camera.add(veil);

  // And it goes out of focus, as on the website: the place drawn small once (it holds still while a bottle is out),
  // softened and laid over the view, just behind the veil.
  const floatTarget = (() => {
    try {
      return renderer.extensions.has("EXT_color_buffer_half_float") ||
        renderer.extensions.has("EXT_color_buffer_float")
        ? THREE.HalfFloatType
        : THREE.UnsignedByteType;
    } catch {
      return THREE.UnsignedByteType;
    }
  })();
  const small = (depthBuffer: boolean) =>
    new THREE.WebGLRenderTarget(1, 1, {
      type: floatTarget,
      depthBuffer,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
  const backdrop = small(true);
  const softened = small(false);
  const passMaterial = new THREE.ShaderMaterial({
    uniforms: { map: { value: backdrop.texture }, texel: { value: new THREE.Vector2(1, 1) } },
    vertexShader: PASS_VERTEX,
    fragmentShader: BLUR_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const pass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), passMaterial);
  pass.frustumCulled = false;
  const passScene = new THREE.Scene();
  passScene.add(pass);
  const passCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const blurMaterial = new THREE.ShaderMaterial({
    uniforms: { map: { value: softened.texture }, opacity: { value: 0 } },
    vertexShader: SHOW_VERTEX,
    fragmentShader: SHOW_FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const blur = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), blurMaterial);
  blur.position.set(0, 0, -0.21);
  blur.renderOrder = 0.5;
  blur.visible = false;
  camera.add(blur);
  /** The small picture no longer shows the place as it is: drawn again before the next frame with a bottle out. */
  let backdropStale = true;
  const fitBackdrop = () => {
    const w = Math.max(1, gl.drawingBufferWidth);
    const h = Math.max(1, gl.drawingBufferHeight);
    const sw = Math.max(1, Math.ceil(w / BLUR_SCALE));
    const sh = Math.max(1, Math.ceil(h / BLUR_SCALE));
    backdrop.setSize(sw, sh);
    softened.setSize(sw, sh);
    passMaterial.uniforms.texel!.value.set(1 / sw, 1 / sh);
    // just covering the view at its distance from the camera
    const high = 2 * 0.21 * Math.tan((FOV * Math.PI) / 360) * 1.02;
    blur.scale.set((high * w) / h, high, 1);
    backdropStale = true;
  };
  fitBackdrop();
  world.add(camera);

  // The rings round the last bottle taken out, or the ones looked for, at the mouth of each spot: one draw call for all.
  const ringMaterial = new THREE.MeshBasicMaterial({ color: RING, toneMapped: false });
  const ringShape = new THREE.TorusGeometry(0.47, 0.035, 8, 48);
  let ring = new THREE.InstancedMesh(ringShape, ringMaterial, 1);
  ring.visible = false;
  // its instances lie anywhere in the place, which the shape's own bounds do not know
  ring.frustumCulled = false;
  world.add(ring);
  let ringsOn: readonly string[] = [];
  const ringAt = new THREE.Matrix4();

  const applyScheme = (next: Scheme, behind: string) => {
    world.background = new THREE.Color(behind);
    hemi.intensity = SKY[next];
    backdropStale = true;
  };
  applyScheme(scheme, background);

  /** The warm light inside, at the top front of the place, as strong as the place is large. */
  const lightInside = (scene: RackScene) => {
    const size = Math.max(scene.cols, scene.rows) * rack3d.SLOT;
    inside.position.set(0, (scene.rows * rack3d.SLOT) / 2 - 0.35, rack3d.RACK_DEPTH / 2 + 0.4);
    inside.intensity = 0.5 * (6 + size * 1.5);
    inside.distance = Math.max(6, size * 1.4);
  };
  lightInside(first);

  let built = build(first);
  world.add(built.group);

  // The lit ghost: the same outline in gold, clearly there, over its spot while its sheet is open.
  const litMaterial = new THREE.MeshStandardMaterial({
    color: GHOST_GOLD,
    emissive: GHOST_GOLD,
    emissiveIntensity: 0.35,
    roughness: 0.25,
    metalness: 0.1,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  // its own outline, so that it stays over its spot when the place is built again with that spot taken (a bottle of
  // this phone's waiting there, unseen, for the sheet to close)
  const litGeometry = bottleGeometry(thin(lathePoints(GHOST_SHAPE), 2), 14);
  litGeometry.deleteAttribute("uv");
  const lit = new THREE.Mesh(litGeometry, litMaterial);
  lit.visible = false;
  world.add(lit);
  const gm = new THREE.Matrix4();
  let ghostsOn = false;
  let litSpot: string | null = null;
  /** The bottles sliding in, as last asked (setSlides). */
  let sliding = new Map<string, SlideDraw>();
  /** Where a bottle of this phone waits, unseen, for its sheet to close: its spot keeps the lit ghost meanwhile. */
  const waitingAt = (spot: string) => {
    for (const slide of sliding.values()) {
      if (slide.progress >= 0) continue;
      const b = built.bottles.get(slide.bottleId);
      if (b && spotKey(b.row, b.col) === spot) return b.at;
    }
    return undefined;
  };
  /** The ghosts as asked (on or off, which one lit), on the place as it is built now. */
  const applyGhosts = () => {
    const g = built.ghosts;
    const entry = ghostsOn && litSpot ? g?.index.get(litSpot) : undefined;
    // lit over an empty spot, or over this phone's bottle that waits there; never over somebody else's bottle
    const at = entry?.at ?? (ghostsOn && litSpot ? waitingAt(litSpot) : undefined);
    lit.visible = at !== undefined;
    if (at) {
      lit.position.set(at[0], at[1], at[2]);
      lit.scale.setScalar(GHOST_LIFT);
    }
    if (!g) return;
    g.mesh.visible = ghostsOn;
    // the lit one's own instance steps aside under it, so the two are not drawn over each other; the rest in place
    for (const [, spot] of g.index) {
      if (spot === entry) gm.makeScale(0, 0, 0);
      else gm.makeTranslation(spot.at[0], spot.at[1], spot.at[2]);
      g.mesh.setMatrixAt(spot.i, gm);
    }
    g.mesh.instanceMatrix.needsUpdate = true;
  };
  const slideColour = new THREE.Color();
  const gold = new THREE.Color(GHOST_GOLD);
  const real = new THREE.Color();
  const roll = new THREE.Quaternion();
  const ALONG = new THREE.Vector3(0, 0, 1);
  const slidePosition = new THREE.Vector3();
  const slideScale = new THREE.Vector3();
  /**
   * A bottle in its spot drawn as it is on its way in (`slide`), or at home as itself (null). A bottle on display
   * stays out of the rack: only its colours are put right, for when it goes back.
   */
  const drawSlide = (bottleId: string, slide: SlideDraw | null) => {
    const entry = built.index.get(bottleId);
    const bottle = built.bottles.get(bottleId);
    if (!entry || !bottle) return;
    const out = hero?.bottleId === bottleId;
    const pose = slide && slide.progress >= 0 ? slidePose(slide.progress) : null;
    if (out || (slide && !pose)) gm.makeScale(0, 0, 0);
    else if (!pose) gm.makeTranslation(entry.at[0], entry.at[1], entry.at[2]);
    else {
      // in front of its spot, turned a little about its length, and a touch smaller: home as it settles
      slidePosition.set(entry.at[0], entry.at[1], entry.at[2] + pose.out * BOTTLE_LENGTH);
      roll.setFromAxisAngle(ALONG, pose.roll);
      gm.compose(slidePosition, roll, slideScale.setScalar(pose.scale));
    }
    const mix = slide?.gold && pose ? pose.colour : slide?.gold ? 0 : 1;
    const [bodies, caps] = entry.meshes;
    for (const [mesh, tone] of [
      [bodies, GLASS[bottle.type]],
      [caps, capsuleTint(bottle.type)],
    ] as const) {
      if (!mesh) continue;
      mesh.setMatrixAt(entry.i, gm);
      mesh.setColorAt(entry.i, slideColour.copy(gold).lerp(real.set(tone), mix));
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };

  // The glow round the bottles at their best: one shell per bottle in one instanced mesh, added light, no depth of its
  // own (it never hides what is behind it), built again only when the set or the place changes.
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: GLOW,
    transparent: true,
    opacity: GLOW_OPACITY,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.BackSide,
    toneMapped: false,
  });
  const glowGeometry = bottleGeometry(thin(lathePoints(GHOST_SHAPE), 2), 12);
  glowGeometry.deleteAttribute("uv");
  let glowIds: ReadonlySet<string> = new Set();
  let halo: THREE.InstancedMesh | null = null;
  /** The glow as asked, on the place as it is built now: none round a bottle on display or on its way in. */
  const applyGlow = () => {
    const ids = [...glowIds].filter((id) => built.bottles.has(id));
    if (!halo || halo.count !== ids.length) {
      if (halo) {
        world.remove(halo);
        halo.dispose();
      }
      halo =
        ids.length > 0 ? new THREE.InstancedMesh(glowGeometry, glowMaterial, ids.length) : null;
      if (halo) {
        halo.renderOrder = 1; // over the glass, under the bottle on display
        world.add(halo);
      }
    }
    if (!halo) return;
    ids.forEach((id, i) => {
      const at = built.bottles.get(id)!.at;
      const away = hero?.bottleId === id || sliding.has(id);
      if (away) gm.makeScale(0, 0, 0);
      else gm.makeScale(GLOW_SIZE, GLOW_SIZE, GLOW_SIZE).setPosition(at[0], at[1], at[2]);
      halo!.setMatrixAt(i, gm);
    });
    halo.instanceMatrix.needsUpdate = true;
  };
  let hero: Hero | null = null;
  let pose: Pose | null = null;
  /** The label textures, by key, the newest last. */
  const labels = new Map<string, Label>();
  /** Which label each bottle wears now, by bottle (setLabels). */
  let wearing: ReadonlyMap<string, string> = new Map();
  /** The key of the texture a bottle's label is on the GPU under, if it is. */
  const labelKeyOf = (bottleId: string): string | null => {
    const key = wearing.get(bottleId);
    return key && labels.has(key) ? key : null;
  };
  /** The texture the bottle on display is dressed in now (null: the drawn label). */
  let heroLabel: string | null = null;
  const dressed = (bottle: SceneBottle): Hero => {
    heroLabel = labelKeyOf(bottle.bottleId);
    return heroOf(bottle, heroLabel ? labels.get(heroLabel) : undefined);
  };
  let seen = "";
  const m = new THREE.Matrix4();
  const shown = new THREE.Quaternion();
  const turned = new THREE.Quaternion();

  /** The bottle in its spot drawn, or (while it is out) left out of the rack. */
  const inRack = (bottleId: string, there: boolean) => {
    const entry = built.index.get(bottleId);
    if (!entry) return;
    if (there) m.makeTranslation(entry.at[0], entry.at[1], entry.at[2]);
    else m.makeScale(0, 0, 0);
    for (const mesh of entry.meshes) {
      mesh.setMatrixAt(entry.i, m);
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  /** The bottle on display dressed again: in its real label, or the drawn one. */
  const redressHero = () => {
    const bottle = hero ? built.bottles.get(hero.bottleId) : undefined;
    if (!hero || !bottle) return;
    world.remove(hero.group);
    hero.dispose();
    hero = dressed(bottle);
    world.add(hero.group);
  };
  /** Dressed again only when its label changed. */
  const checkHero = () => {
    if (hero && labelKeyOf(hero.bottleId) !== heroLabel) redressHero();
  };

  const freeLabel = (key: string) => {
    labels.get(key)?.texture.dispose();
    labels.delete(key);
  };

  /**
   * Whether the picture really reached the texture. expo-gl says nothing when it cannot read the file: the texture is
   * then left empty. Every pixel of a picture it read is opaque (it decodes to RGBA), so a few points of the texture
   * are read back, once, through a framebuffer of its own.
   */
  const filled = (texture: THREE.Texture, width: number, height: number): boolean => {
    const handle = (renderer.properties.get(texture) as { __webglTexture?: WebGLTexture })
      .__webglTexture;
    if (!handle) return false;
    const context = gl as unknown as WebGL2RenderingContext;
    const framebuffer = context.createFramebuffer();
    if (!framebuffer) return false;
    try {
      renderer.state.bindFramebuffer(context.FRAMEBUFFER, framebuffer);
      context.framebufferTexture2D(
        context.FRAMEBUFFER,
        context.COLOR_ATTACHMENT0,
        context.TEXTURE_2D,
        handle,
        0,
      );
      if (context.checkFramebufferStatus(context.FRAMEBUFFER) !== context.FRAMEBUFFER_COMPLETE)
        return false;
      const pixel = new Uint8Array(4);
      for (const [fx, fy] of [
        [0.5, 0.5],
        [0.25, 0.25],
        [0.75, 0.75],
      ] as const) {
        const x = Math.min(width - 1, Math.floor(width * fx));
        const y = Math.min(height - 1, Math.floor(height * fy));
        context.readPixels(x, y, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
        if (pixel[3] !== 255) return false;
      }
      return true;
    } finally {
      renderer.state.bindFramebuffer(context.FRAMEBUFFER, null);
      context.deleteFramebuffer(framebuffer);
    }
  };

  const dropHero = () => {
    if (!hero) return;
    inRack(hero.bottleId, true);
    world.remove(hero.group);
    hero.dispose();
    hero = null;
  };

  const placeRings = () => {
    let n = 0;
    for (const id of ringsOn) {
      const b = built.bottles.get(id);
      // not round the empty spot of the bottle on display
      if (!b || hero?.bottleId === id) continue;
      ringAt.makeTranslation(b.at[0], b.at[1], rack3d.BOTTLE_LENGTH / 2 + 0.02);
      ring.setMatrixAt(n++, ringAt);
    }
    ring.count = n;
    ring.visible = n > 0;
    ring.instanceMatrix.needsUpdate = true;
  };

  /** Where the hero stands this frame: between lying in its spot and upright, square to the camera, turned. */
  const placeHero = () => {
    const rise = hero && pose ? pose.rise : 0;
    veil.visible = rise > 0;
    veilMaterial.opacity = 0.5 * rise;
    blur.visible = rise > 0;
    blurMaterial.uniforms.opacity!.value = rise;
    if (!hero || !pose) return;
    turned.setFromAxisAngle(UP, pose.turn);
    shown.copy(camera.quaternion).multiply(turned);
    hero.group.quaternion.copy(LIE).slerp(shown, pose.rise);
    hero.group.position.set(...pose.at);
    hero.group.scale.setScalar(pose.scale);
  };

  return {
    setOrbit: (orbit) => {
      const key = `${orbit.azimuth} ${orbit.elevation} ${orbit.distance} ${orbit.target.join(" ")}`;
      if (key !== seen) backdropStale = true;
      seen = key;
      camera.position.set(...eyeOf(orbit));
      camera.lookAt(...orbit.target);
      camera.far = orbit.distance * 4 + 40;
      camera.updateProjectionMatrix();
    },
    setShowcase: (bottleId, next) => {
      if (hero && hero.bottleId !== bottleId) dropHero();
      const bottle = bottleId ? built.bottles.get(bottleId) : undefined;
      if (!bottleId || !next || !bottle) {
        const was = hero !== null;
        dropHero();
        pose = null;
        if (was) applyGlow();
        return;
      }
      if (!hero) {
        hero = dressed(bottle);
        world.add(hero.group);
        inRack(bottleId, false);
        backdropStale = true;
        applyGlow();
      }
      pose = next;
    },
    setScheme: applyScheme,
    setLabels: (current) => {
      wearing = current;
      const worn = new Set(current.values());
      for (const key of [...labels.keys()]) if (!worn.has(key)) freeLabel(key);
      // before the next frame: the freed texture is never drawn
      checkHero();
    },
    setLabel: (key, bottleId, photo) => {
      if (wearing.get(bottleId) !== key) return false; // a label it no longer wears
      const bytes = textureBytes(photo.width, photo.height);
      // room first, then the new texture: the oldest go, never the one on display; one before it is made, the rest
      // once it is usable (label-cache.ts, evictionPlan)
      const kept = [...labels].map(([k, l]) => ({ key: k, bytes: l.bytes }));
      const onDisplay = hero ? (wearing.get(hero.bottleId) ?? null) : null;
      const plan = evictionPlan(kept, bytes, LABEL_BUDGET, onDisplay);
      for (const old of plan.before) freeLabel(old);
      const fit = labelFit(photo);
      const texture = new THREE.DataTexture(null, photo.width, photo.height);
      // expo-gl reads the picture from the file itself (the way expo-three hands it a file)
      (texture.image as unknown as { data: unknown }).data = { localUri: photo.uri };
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false; // labelFit turns it the right way up
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      texture.repeat.set(...fit.repeat);
      texture.offset.set(...fit.offset);
      texture.needsUpdate = true;
      let ok = false;
      try {
        renderer.initTexture(texture);
        ok = filled(texture, photo.width, photo.height);
      } catch {
        ok = false;
      }
      if (!ok) {
        texture.dispose();
        return false;
      }
      for (const old of plan.after) freeLabel(old);
      freeLabel(key);
      labels.set(key, { texture, aspect: fit.aspect, bytes });
      // the bottle on display puts it on at once (also over a texture of the same key just freed)
      if (hero?.bottleId === bottleId) redressHero();
      return true;
    },
    hasLabel: (key) => labels.has(key),
    setScene: (scene) => {
      world.remove(built.group);
      built.dispose();
      built = build(scene);
      world.add(built.group);
      // a bottle still on its way in goes on from where it was, in the new build; one no longer here is forgotten
      sliding = new Map([...sliding].filter(([id]) => built.bottles.has(id)));
      for (const [id, slide] of sliding) drawSlide(id, slide);
      applyGhosts();
      lightInside(scene);
      backdropStale = true;
      // a bottle on display that is no longer in the place (opened, moved elsewhere) goes; one still there stays out
      if (hero && !built.bottles.has(hero.bottleId)) {
        world.remove(hero.group);
        hero.dispose();
        hero = null;
        pose = null;
      } else if (hero) inRack(hero.bottleId, false);
      applyGlow();
    },
    resize: () => {
      renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false);
      camera.aspect = gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight);
      camera.updateProjectionMatrix();
      fitBackdrop();
    },
    setRings: (bottleIds) => {
      ringsOn = bottleIds;
      if (bottleIds.length <= ring.instanceMatrix.count) return;
      world.remove(ring);
      ring.dispose();
      ring = new THREE.InstancedMesh(ringShape, ringMaterial, bottleIds.length);
      ring.frustumCulled = false;
      world.add(ring);
    },
    setGhosts: (on) => {
      ghostsOn = on;
      applyGhosts();
    },
    setGhostLit: (spot) => {
      if (spot === litSpot) return;
      litSpot = spot;
      applyGhosts();
    },
    setSlides: (slides) => {
      if (slides.length === 0 && sliding.size === 0) return;
      const next = new Map(slides.map((slide) => [slide.bottleId, slide]));
      const waiting = (m: ReadonlyMap<string, SlideDraw>) =>
        [...m.values()]
          .filter((slide) => slide.progress < 0)
          .map((slide) => slide.bottleId)
          .join(" ");
      const changed = waiting(next) !== waiting(sliding) || next.size !== sliding.size;
      // home as itself: a bottle that has settled, or whose movement ended (taken out on its way in)
      for (const id of sliding.keys()) if (!next.has(id)) drawSlide(id, null);
      sliding = next;
      for (const [id, slide] of sliding) drawSlide(id, slide);
      // the lit ghost and the glow follow only when who is waiting or sliding changed, not on every frame
      if (changed) {
        applyGhosts();
        applyGlow();
      }
    },
    setGlow: (bottleIds) => {
      glowIds = bottleIds;
      applyGlow();
    },
    setGlowLevel: (level) => {
      glowMaterial.opacity = GLOW_OPACITY * level;
    },
    render: () => {
      placeHero();
      placeRings();
      if (blur.visible) {
        if (backdropStale) {
          // the place alone, without the bottle on display or anything laid over it
          const was = { hero: hero?.group.visible ?? false, ring: ring.visible };
          if (hero) hero.group.visible = false;
          veil.visible = blur.visible = false;
          built.group.visible = true;
          renderer.setRenderTarget(backdrop);
          renderer.render(world, camera);
          // softened once, into the second small picture
          renderer.setRenderTarget(softened);
          renderer.render(passScene, passCamera);
          renderer.setRenderTarget(null);
          if (hero) hero.group.visible = was.hero;
          veil.visible = blur.visible = true;
          ring.visible = was.ring;
          backdropStale = false;
        }
        // once the blur covers it all, the sharp place underneath need not be drawn
        const covered = (blurMaterial.uniforms.opacity!.value as number) >= 0.999;
        built.group.visible = !covered;
        if (covered) ring.visible = false;
      } else built.group.visible = true;
      renderer.render(world, camera);
      gl.endFrameEXP();
    },
    dispose: () => {
      dropHero();
      built.dispose();
      for (const kept of labels.values()) kept.texture.dispose();
      labels.clear();
      backdrop.dispose();
      softened.dispose();
      pass.geometry.dispose();
      passMaterial.dispose();
      blur.geometry.dispose();
      blurMaterial.dispose();
      room?.dispose();
      veil.geometry.dispose();
      veilMaterial.dispose();
      ring.dispose();
      ringShape.dispose();
      ringMaterial.dispose();
      litMaterial.dispose();
      litGeometry.dispose();
      halo?.dispose();
      glowGeometry.dispose();
      glowMaterial.dispose();
      renderer.dispose();
    },
  };
}
