import { rack3d, type WineType } from "@cellr/domain";
import type { ExpoWebGLRenderingContext } from "expo-gl";
import * as THREE from "three";
import type { Scheme } from "../../../ui/theme";
import { labelPaper } from "../../../ui/tokens";
import { WINE_TINT } from "../kinds";
import { eyeOf, type Orbit } from "./camera";
import type { Board, BoardMaterial, RackScene, SceneBottle } from "./scene-model";
import type { Pose } from "./showcase";

/**
 * THE 3D PLACE DRAWN WITH THREE.JS on expo-gl's WebGL context. All the numbers come from scene-model.ts and camera.ts;
 * this file only turns them into meshes. Built to stay light on a phone:
 *
 * - one InstancedMesh per bottle shape for the glass, and one for the capsules, coloured per bottle (a 30 by 30 rack
 *   is a handful of draw calls, not 1,800);
 * - one InstancedMesh per kind of board (frame, shelf, back, lip, light strip);
 * - a coarser bottle for a big place (`detail: "light"`), which at that distance looks the same;
 * - no shadows, no textures, no post-processing; it draws only when the view asks (draw-loop.ts).
 *
 * A bottle lies on its side, neck towards the viewer, so from the front its capsule is what shows: the capsule takes
 * the wine type's colour, as the map's dots do, and the glass the colour of real glass for that wine (`rack3d.GLASS`).
 */

const { BOTTLE_LENGTH, SHAPES, STORAGE_LOOK, GLASS, FOV, lathePoints, capsulePoints } = rack3d;

export interface RackRenderer {
  setOrbit: (orbit: Orbit) => void;
  /** The bottle taken out of the rack and where it is now on its way to the display (showcase.ts); null: none. */
  setShowcase: (bottleId: string | null, pose: Pose | null) => void;
  /** Light or dark, with the page's background colour behind the place. */
  setScheme: (scheme: Scheme, background: string) => void;
  /** A new reading of the place (a bottle added, moved or taken out). */
  setScene: (scene: RackScene) => void;
  /** The view changed size. */
  resize: () => void;
  render: () => void;
  dispose: () => void;
}

/** How the lights stand in each scheme: a warm key light from the upper left, a soft fill from the sky. */
const LIGHTS: Record<Scheme, { sky: string; ground: string; hemi: number; key: number; fill: number }> = {
  light: { sky: "#fff6ea", ground: "#6b5544", hemi: 1.25, key: 1.9, fill: 0.5 },
  dark: { sky: "#f5e6d3", ground: "#2a1c16", hemi: 0.95, key: 1.7, fill: 0.45 },
};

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
const thin = (pts: Array<[number, number]>, every: number) =>
  every <= 1 ? pts : pts.filter((_, i) => i === 0 || i === pts.length - 1 || i % every === 0);

/** A lathe from a [radius, height] profile, laid on its side with the neck towards +z and its middle at 0. */
function bottleGeometry(profile: Array<[number, number]>, segments: number): THREE.BufferGeometry {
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
  /** Where each bottle is in its shape's meshes. */
  index: Map<string, { meshes: THREE.InstancedMesh[]; i: number; at: readonly [number, number, number] }>;
  bottles: Map<string, SceneBottle>;
  dispose: () => void;
}

function boardMaterial(scene: RackScene, material: BoardMaterial): THREE.Material {
  const look = STORAGE_LOOK[scene.kind];
  switch (material) {
    case "frame":
      return new THREE.MeshStandardMaterial({ color: look.frame.tone, ...SURFACE[look.frame.material] });
    case "shelf":
      return new THREE.MeshStandardMaterial({ color: look.shelf.tone, ...SURFACE[look.shelf.material] });
    case "back":
      return new THREE.MeshStandardMaterial({ color: look.back, roughness: 0.95, metalness: 0 });
    case "lip":
      return new THREE.MeshStandardMaterial({ color: "#9aa0a6", roughness: 0.35, metalness: 0.6 });
    case "glow":
      return new THREE.MeshBasicMaterial({ color: "#ffd49a" });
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
  geometries.push(box);
  const byMaterial = new Map<BoardMaterial, Board[]>();
  for (const b of scene.boards) byMaterial.set(b.material, [...(byMaterial.get(b.material) ?? []), b]);
  for (const [material, boards] of byMaterial) {
    const mat = boardMaterial(scene, material);
    materials.push(mat);
    const mesh = new THREE.InstancedMesh(box, mat, boards.length);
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

  return {
    group,
    index,
    bottles: new Map(scene.bottles.map((b) => [b.bottleId, b])),
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const mat of materials) mat.dispose();
      for (const child of group.children) if (child instanceof THREE.InstancedMesh) child.dispose();
    },
  };
}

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
 * The bottle on display, drawn on its own and finely: upright glass, its capsule, and a paper label with a band in the
 * wine's colour, so that a turn of the finger can be seen (the name and vintage are in the card under it).
 */
function heroOf(b: SceneBottle): Hero {
  const group = new THREE.Group();
  const spec = SHAPES[b.shape];
  const upright = (pts: Array<[number, number]>, segments: number) => {
    const g = new THREE.LatheGeometry(
      pts.map(([r, y]) => new THREE.Vector2(r, y)),
      segments,
    );
    g.translate(0, -BOTTLE_LENGTH / 2, 0);
    return g;
  };
  const heel = b.shape === "champagne" ? 0.045 : 0.035;
  const labelHeight = (spec.bodyEnd - heel) * BOTTLE_LENGTH * 0.62;
  const labelMiddle = ((heel + spec.bodyEnd) / 2) * BOTTLE_LENGTH - BOTTLE_LENGTH / 2;
  // centred on +z: the side that faces the camera on display
  const band = (radius: number, height: number) =>
    new THREE.CylinderGeometry(radius, radius, height, 40, 1, true, -1.25, 2.5);
  const geometries = [
    upright(lathePoints(b.shape), 32),
    upright(capsulePoints(b.shape), 24),
    band(spec.radius + 0.006, labelHeight),
    band(spec.radius + 0.009, labelHeight * 0.09),
  ];
  const tint = WINE_TINT[b.type];
  const materials = [
    new THREE.MeshStandardMaterial({ color: GLASS[b.type], roughness: 0.16, metalness: 0.1 }),
    new THREE.MeshStandardMaterial({ color: tint, roughness: 0.34, metalness: 0.36 }),
    new THREE.MeshStandardMaterial({ color: labelPaper.paper, roughness: 0.92, metalness: 0 }),
    new THREE.MeshStandardMaterial({ color: tint, roughness: 0.6, metalness: 0 }),
  ];
  const meshes = geometries.map((g, i) => new THREE.Mesh(g, materials[i]));
  meshes[2]!.position.y = labelMiddle;
  meshes[3]!.position.y = labelMiddle + labelHeight * 0.3;
  group.add(...meshes);
  return {
    bottleId: b.bottleId,
    group,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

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
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    FOV,
    gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight),
    0.1,
    400,
  );
  const hemi = new THREE.HemisphereLight();
  const key = new THREE.DirectionalLight();
  key.position.set(-6, 9, 12);
  const fill = new THREE.DirectionalLight();
  fill.position.set(8, -2, 6);
  world.add(hemi, key, fill);

  const applyScheme = (next: Scheme, behind: string) => {
    const l = LIGHTS[next];
    world.background = new THREE.Color(behind);
    hemi.color.set(l.sky);
    hemi.groundColor.set(l.ground);
    hemi.intensity = l.hemi;
    key.intensity = l.key;
    fill.intensity = l.fill;
  };
  applyScheme(scheme, background);

  let built = build(first);
  world.add(built.group);
  let hero: Hero | null = null;
  let pose: Pose | null = null;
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

  const dropHero = () => {
    if (!hero) return;
    inRack(hero.bottleId, true);
    world.remove(hero.group);
    hero.dispose();
    hero = null;
  };

  /** Where the hero stands this frame: between lying in its spot and upright, square to the camera, turned. */
  const placeHero = () => {
    if (!hero || !pose) return;
    turned.setFromAxisAngle(UP, pose.turn);
    shown.copy(camera.quaternion).multiply(turned);
    hero.group.quaternion.copy(LIE).slerp(shown, pose.rise);
    hero.group.position.set(...pose.at);
    hero.group.scale.setScalar(pose.scale);
  };

  return {
    setOrbit: (orbit) => {
      camera.position.set(...eyeOf(orbit));
      camera.lookAt(0, 0, 0);
      camera.far = orbit.distance * 4 + 40;
      camera.updateProjectionMatrix();
    },
    setShowcase: (bottleId, next) => {
      if (hero && hero.bottleId !== bottleId) dropHero();
      const bottle = bottleId ? built.bottles.get(bottleId) : undefined;
      if (!bottleId || !next || !bottle) {
        dropHero();
        pose = null;
        return;
      }
      if (!hero) {
        hero = heroOf(bottle);
        world.add(hero.group);
        inRack(bottleId, false);
      }
      pose = next;
    },
    setScheme: applyScheme,
    setScene: (scene) => {
      world.remove(built.group);
      built.dispose();
      built = build(scene);
      world.add(built.group);
      // a bottle on display that is no longer in the place (opened, moved elsewhere) goes; one still there stays out
      if (hero && !built.bottles.has(hero.bottleId)) {
        world.remove(hero.group);
        hero.dispose();
        hero = null;
        pose = null;
      } else if (hero) inRack(hero.bottleId, false);
    },
    resize: () => {
      renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false);
      camera.aspect = gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight);
      camera.updateProjectionMatrix();
    },
    render: () => {
      placeHero();
      renderer.render(world, camera);
      gl.endFrameEXP();
    },
    dispose: () => {
      dropHero();
      built.dispose();
      renderer.dispose();
    },
  };
}
