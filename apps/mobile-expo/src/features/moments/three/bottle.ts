import { rack3d, type WineType } from "@cellr/domain";
import * as THREE from "three";
import { labelPaper } from "../../../ui/tokens";
import { WINE_TINT } from "../../places/kinds";
import { labelFit, type LabelPhoto } from "../../places/rack3d/label-photo";

/**
 * A REAL BOTTLE IN 3D, standing upright with its middle at 0: shared by the moments (docs/mobile/OPEN-MOMENT.md). Its
 * shape, glass and wine are the 3D cellar's (`rack3d`: the same profiles the web and the app's racks draw), its label
 * the household's photo where there is one (label-photo.ts, as the 3D cellar wears it) and otherwise the drawn paper
 * label with a band in the wine's colour. On top, a cork in the neck, with the foil cut below the lip, as a bottle is
 * when it is about to be opened: `cork` is its own object, to be pulled.
 *
 * Every material can fade (`setOpacity`), and `dispose` frees all of it, the label's texture too. A photo that is only
 * there after the bottle was made goes on with `setLabel`.
 */
export interface Bottle3D {
  group: THREE.Group;
  /** The cork, at rest in the neck: move it up along y to pull it. */
  cork: THREE.Object3D;
  /** How far up (in the bottle's units) the cork can come before it is out. */
  corkTravel: number;
  /** Puts on a label photo that came after the bottle was made; false when it cannot (the drawn label stays). */
  setLabel: (photo: LabelPhoto) => boolean;
  setOpacity: (opacity: number) => void;
  dispose: () => void;
}

const { BOTTLE_LENGTH, SHAPES, GLASS_TINT, GLASS_CLEAR, LIQUID } = rack3d;
const CORK = "#c49a6c";
const CORK_END = "#a8784b";

/** A lathe from a [radius, height] profile, upright, its middle at 0. */
const upright = (pts: [number, number][], segments: number) => {
  const g = new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
  g.translate(0, -BOTTLE_LENGTH / 2, 0);
  return g;
};

/** A piece of cylinder round the glass, centred on +z: the side that faces the camera (as three-scene.ts wraps it). */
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

/** The label photo as a texture, read by expo-gl from its file; null when it does not reach the GPU. */
function labelTexture(
  renderer: THREE.WebGLRenderer,
  photo: LabelPhoto,
): { texture: THREE.Texture; aspect: number } | null {
  const fit = labelFit(photo);
  const texture = new THREE.DataTexture(null, photo.width, photo.height);
  // expo-gl reads the picture from the file itself (as the 3D cellar hands it over)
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
  try {
    renderer.initTexture(texture);
    return { texture, aspect: fit.aspect };
  } catch {
    texture.dispose();
    return null;
  }
}

export function createBottle({
  type,
  renderer,
  label,
}: {
  type: WineType;
  renderer: THREE.WebGLRenderer;
  /** The label photo's file, or null: the drawn label. */
  label: LabelPhoto | null;
}): Bottle3D {
  const shape = rack3d.shapeOf(type);
  const spec = SHAPES[shape];
  const L = BOTTLE_LENGTH;
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.MeshStandardMaterial[] = [];
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.MeshStandardMaterial,
    order: number,
    into: THREE.Object3D = group,
  ) => {
    geometries.push(geometry);
    materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = order;
    into.add(mesh);
    return mesh;
  };
  const fading = { transparent: true, opacity: 1 } as const;

  // the wine inside first, then the glass round it: clear glass lets the wine's colour through
  add(
    upright(rack3d.liquidPoints(shape), 32),
    new THREE.MeshStandardMaterial({
      color: LIQUID[type],
      roughness: 0.3,
      metalness: 0,
      ...fading,
    }),
    1,
  );
  const clear = GLASS_CLEAR[type];
  const glass = new THREE.MeshStandardMaterial({
    color: GLASS_TINT[type],
    roughness: 0.06,
    metalness: 0.12,
    envMapIntensity: 1.4,
    transparent: true,
    opacity: 1 - clear * 0.6,
    depthWrite: false,
  });
  add(upright(rack3d.lathePoints(shape), 40), glass, 2);
  const glassOpacity = glass.opacity;

  // the foil, cut below the lip: only the part on the neck stays
  const lipFrom = (1 - spec.lipHeight) * L;
  const foil = rack3d.capsulePoints(shape).filter(([, y]) => y < lipFrom - 0.02 * L);
  if (foil.length > 1) {
    const top = foil.at(-1)!;
    add(
      upright([...foil, [top[0] - 0.012, top[1]]], 28),
      new THREE.MeshStandardMaterial({
        color: WINE_TINT[type],
        roughness: 0.34,
        metalness: 0.4,
        side: THREE.DoubleSide,
        ...fading,
      }),
      3,
    );
  }

  // the label: the household's photo, or the drawn paper with the wine's band; a photo that comes later replaces it
  const band = rack3d.labelBand(shape);
  let opacity = 1;
  let dressed: { materials: THREE.MeshStandardMaterial[]; free: () => void } | null = null;
  const dress = (photo: LabelPhoto | null): boolean => {
    const texture = photo ? labelTexture(renderer, photo) : null;
    if (photo && !texture) return false;
    const own: THREE.BufferGeometry[] = [];
    const mats: THREE.MeshStandardMaterial[] = [];
    const into = new THREE.Group();
    const put = (geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial) => {
      own.push(geometry);
      mats.push(material);
      material.opacity = opacity;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = 3;
      into.add(mesh);
    };
    if (texture) {
      put(
        wrap(rack3d.labelWrap(shape, texture.aspect, "front")),
        new THREE.MeshStandardMaterial({
          map: texture.texture,
          emissive: "#ffffff",
          emissiveMap: texture.texture,
          emissiveIntensity: 0.12,
          roughness: 0.72,
          metalness: 0,
          ...fading,
        }),
      );
    } else {
      const height = band.to - band.from;
      const paper = { radius: band.radius, thetaStart: -1.25, thetaLength: 2.5 };
      put(
        wrap({ ...paper, bottom: band.from, top: band.to }),
        new THREE.MeshStandardMaterial({ color: labelPaper.paper, roughness: 0.92, ...fading }),
      );
      put(
        wrap({
          ...paper,
          radius: band.radius + 0.003,
          bottom: band.to - height * 0.25,
          top: band.to - height * 0.16,
        }),
        new THREE.MeshStandardMaterial({ color: WINE_TINT[type], roughness: 0.6, ...fading }),
      );
    }
    dressed?.free();
    group.add(into);
    dressed = {
      materials: mats,
      free: () => {
        group.remove(into);
        for (const g of own) g.dispose();
        for (const m of mats) m.dispose();
        texture?.texture.dispose();
      },
    };
    return true;
  };
  if (!dress(label)) dress(null);

  // the cork, most of it in the neck and its end just above the lip; a sparkling wine's has its mushroom cap
  const cork = new THREE.Group();
  const corkRadius = spec.neckRadius * 0.86;
  const corkLength = 0.13 * L;
  const corkMaterial = new THREE.MeshStandardMaterial({ color: CORK, roughness: 0.95, ...fading });
  const body = add(
    new THREE.CylinderGeometry(corkRadius, corkRadius * 0.94, corkLength, 24),
    corkMaterial,
    0,
    cork,
  );
  body.position.y = -corkLength / 2;
  if (type === "sparkling") {
    const cap = add(
      new THREE.CylinderGeometry(corkRadius * 1.25, corkRadius * 1.3, 0.035 * L, 24),
      new THREE.MeshStandardMaterial({ color: CORK_END, roughness: 0.9, ...fading }),
      0,
      cork,
    );
    cap.position.y = 0.0175 * L;
  }
  // its end, a little above the lip
  cork.position.y = L / 2 + 0.012 * L;
  group.add(cork);

  return {
    group,
    cork,
    corkTravel: corkLength * 1.05,
    setLabel: (photo) => dress(photo),
    setOpacity: (to) => {
      opacity = to;
      for (const m of materials) m.opacity = m === glass ? glassOpacity * to : to;
      for (const m of dressed?.materials ?? []) m.opacity = to;
    },
    dispose: () => {
      dressed?.free();
      dressed = null;
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
