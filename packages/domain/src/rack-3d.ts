import type { StorageKind, WineType } from "./cellar";

/**
 * The bottle silhouettes in 3D: the three of the web's ui/bottle-glyph.tsx and the app's ui/bottle-shapes.ts, and a
 * Port bottle, which only the app's 3D cellar draws so far (`shapeOf`).
 */
export type BottleShape = "bordeaux" | "burgundy" | "champagne" | "port";

/**
 * THE 3D CELLAR'S GEOMETRY, shared by the web (apps/web/src/features/cellar/three/) and the iPhone app
 * (apps/mobile-expo/src/features/places/rack3d/): import it as `rack3d` from the package's main entry. Plain numbers,
 * no three.js, so both draw the same rack from the same place data (`kind`, `rows`, `cols`).
 *
 * The geometry of the 3D cellar, as plain numbers (no three.js in here, so it is easy to test).
 * Unit of length: the distance between two neighbouring bottles' axes ("one slot").
 */
export const SLOT = 1;
export const BOTTLE_LENGTH = 3.4;
/** Depth of a rack: a bottle with a little air at the back and the neck just inside the front. */
export const RACK_DEPTH = BOTTLE_LENGTH + 0.2;
export const FRAME = 0.14; // thickness of boards
export const FOV = 32;

interface ShapeSpec {
  radius: number;
  /** Where (0..1 of the length) the straight body ends and the shoulder begins / ends. */
  bodyEnd: number;
  shoulderEnd: number;
  neckRadius: number;
  /** The ring at the mouth (the "bague"): how much wider than the neck, and how tall (0..1 of the length). */
  lip: number;
  lipHeight: number;
  /** Where the capsule (foil) starts, 0..1 of the length: a champagne's foil comes down over the neck. */
  capsuleFrom: number;
  /** How far up the wine comes (0..1 of the length), for the bottle on display. */
  fill: number;
}

/**
 * Real proportions of a 75 cl bottle: a Bordeaux is straight with a short, high, round shoulder; a Burgundy slopes
 * all the way from the middle; a Champagne is stouter, heavier at the heel, with a thick ring for the cork wire; a
 * Port is a little slimmer, with a high shoulder, a bulge in its neck and a bar-top stopper.
 */
export const SHAPES: Record<BottleShape, ShapeSpec> = {
  bordeaux: {
    radius: 0.42,
    bodyEnd: 0.62,
    shoulderEnd: 0.76,
    neckRadius: 0.125,
    lip: 1.2,
    lipHeight: 0.035,
    capsuleFrom: 0.84,
    fill: 0.68,
  },
  burgundy: {
    radius: 0.43,
    bodyEnd: 0.47,
    shoulderEnd: 0.8,
    neckRadius: 0.13,
    lip: 1.2,
    lipHeight: 0.035,
    capsuleFrom: 0.85,
    fill: 0.66,
  },
  champagne: {
    radius: 0.46,
    bodyEnd: 0.47,
    shoulderEnd: 0.78,
    neckRadius: 0.14,
    lip: 1.34,
    lipHeight: 0.045,
    capsuleFrom: 0.72,
    fill: 0.7,
  },
  port: {
    radius: 0.41,
    bodyEnd: 0.58,
    shoulderEnd: 0.71,
    neckRadius: 0.13,
    lip: 1.55,
    lipHeight: 0.075,
    capsuleFrom: 0.85,
    fill: 0.64,
  },
};

/**
 * The shape the 3D cellar gives a kind of wine: sparkling in a Champagne bottle, a fortified wine in a Port bottle,
 * a red in a Bordeaux, the rest in a Burgundy. (The web's 2D shapes, wine-visuals.ts `shapeFor`, have no Port.)
 */
export const shapeOf = (type: WineType): BottleShape =>
  type === "sparkling"
    ? "champagne"
    : type === "fortified"
      ? "port"
      : type === "red"
        ? "bordeaux"
        : "burgundy";

/** Half-profile of a bottle as [radius, height] pairs from the base up to the mouth, for a lathe. */
export function lathePoints(shape: BottleShape, length = BOTTLE_LENGTH): Array<[number, number]> {
  const s = SHAPES[shape];
  const heel = shape === "champagne" ? 0.045 : 0.035;
  const pts: Array<[number, number]> = [
    [0, 0],
    [s.radius * 0.8, 0],
    [s.radius * 0.94, 0.008 * length],
    [s.radius * 0.99, heel * 0.6 * length],
    [s.radius, heel * length],
    [s.radius, s.bodyEnd * length],
  ];
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    pts.push([
      s.radius + (s.neckRadius - s.radius) * shoulder(shape, t),
      (s.bodyEnd + (s.shoulderEnd - s.bodyEnd) * t) * length,
    ]);
  }
  const lipFrom = 1 - s.lipHeight;
  if (shape === "port") {
    // the bulge in the neck, between the shoulder and the stopper
    const bulge = (y: number, r: number): [number, number] => [s.neckRadius * r, y * length];
    pts.push(
      bulge(0.79, 1),
      bulge(0.815, 1.16),
      bulge(0.84, 1.22),
      bulge(0.865, 1.12),
      bulge(0.89, 1),
    );
  }
  pts.push(
    [s.neckRadius, (lipFrom - 0.005) * length],
    [s.neckRadius * s.lip, lipFrom * length],
    [s.neckRadius * s.lip, (1 - 0.006) * length],
    [s.neckRadius * (s.lip - 0.08), length],
    [0, length],
  );
  return pts;
}

/**
 * How far (0..1) the shoulder has come in from the body towards the neck at `t` (0..1 along it). A Bordeaux holds
 * its width and turns in late and round; the others slope from the start.
 */
function shoulder(shape: BottleShape, t: number): number {
  const smooth = t * t * (3 - 2 * t);
  if (shape === "bordeaux" || shape === "port") return Math.pow(smooth, 1.35);
  return 1 - Math.pow(1 - smooth, 1.25);
}

/** The outside radius of the bottle at height `y`, read off its profile. */
export function radiusAt(shape: BottleShape, y: number, length = BOTTLE_LENGTH): number {
  const pts = lathePoints(shape, length).slice(1, -1);
  for (let i = 1; i < pts.length; i++) {
    const [r0, y0] = pts[i - 1]!;
    const [r1, y1] = pts[i]!;
    if (y >= y0 && y <= y1)
      return y1 === y0 ? Math.max(r0, r1) : r0 + ((y - y0) / (y1 - y0)) * (r1 - r0);
  }
  return pts.at(-1)![0];
}

/** The capsule: foil pressed over the top of the neck (and, on a champagne, down to the shoulder). */
export function capsulePoints(shape: BottleShape, length = BOTTLE_LENGTH): Array<[number, number]> {
  const s = SHAPES[shape];
  const from = s.capsuleFrom * length;
  const pts: Array<[number, number]> = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const y = from + ((length * 0.999 - from) * i) / steps;
    pts.push([radiusAt(shape, y, length) + 0.007, y]);
  }
  pts.push([0, length + 0.004]);
  return pts;
}

/** The wine inside, a little in from the glass, up to where the bottle is filled. */
export function liquidPoints(shape: BottleShape, length = BOTTLE_LENGTH): Array<[number, number]> {
  const s = SHAPES[shape];
  const top = s.fill * length;
  const pts = lathePoints(shape, length)
    .slice(1, -1)
    .filter(([, y]) => y > 0.012 * length && y < top)
    .map(([r, y]): [number, number] => [Math.max(0.01, r - 0.035), y]);
  return [
    [0, 0.012 * length],
    ...pts,
    [Math.max(0.01, radiusAt(shape, top, length) - 0.035), top],
    [0, top],
  ];
}

/**
 * Glass, seen as it is in a rack (no light through it): dark antique green for reds and sparkling wines, the
 * yellow-green "feuille morte" of white Burgundy, clear flint with the wine showing for rosé, orange and sweet wines.
 * Decorative, never the only carrier of meaning (the name and the type are text elsewhere).
 */
export const GLASS: Record<WineType, string> = {
  red: "#1c2016",
  white: "#5f6537",
  rose: "#caa198",
  sparkling: "#1d2618",
  orange: "#c78a50",
  dessert: "#c99c47",
  fortified: "#231810",
};
/** The glass itself for the bottle on display, where light passes through it to the wine. */
export const GLASS_TINT: Record<WineType, string> = {
  red: "#26321c",
  white: "#98a062",
  rose: "#f3efe6",
  sparkling: "#2a3a22",
  orange: "#f3efe6",
  dessert: "#f3efe6",
  fortified: "#4a3420",
};
/** How much light gets through that glass (0 = none, 1 = clear). */
export const GLASS_CLEAR: Record<WineType, number> = {
  red: 0.32,
  white: 0.74,
  rose: 0.96,
  sparkling: 0.4,
  orange: 0.96,
  dessert: 0.96,
  fortified: 0.32,
};
/** The wine's own colour, seen through clear glass. */
export const LIQUID: Record<WineType, string> = {
  red: "#22060c",
  white: "#b89c4a",
  rose: "#e79c8f",
  sparkling: "#e4cf86",
  orange: "#cf7d32",
  dessert: "#d1922a",
  fortified: "#4d1a0e",
};
export const FOIL: Record<WineType, string> = {
  red: "#6e1f2c",
  white: "#c9b880",
  rose: "#e6d6c6",
  sparkling: "#c4a058",
  orange: "#a65f2a",
  dessert: "#b48a3a",
  fortified: "#5a3a22",
};

/**
 * What each kind of storage is made of. Wood for racks and cabinets (walnut, a warmer dark wood, oak for open
 * shelving), brushed dark metal with beech shelves for a wine fridge, blackened steel for a wall mount.
 */
export interface StorageLook {
  /** The frame: sides, top, bottom. */
  frame: { tone: string; material: "wood" | "brushed" | "steel" };
  /** The shelves the bottles lie on. */
  shelf: { tone: string; material: "wood" | "brushed" | "steel" };
  /** The back. */
  back: string;
  /** Upright dividers between the bottles (a fridge and a wall mount have none). */
  dividers: boolean;
  /** A thin metal edge on each shelf (a fridge's slide-out shelves). */
  lip: boolean;
  /** A warm light strip at the top inside (a fridge). */
  glow: boolean;
  /** Board thickness, as a share of FRAME. */
  board: number;
}
export const STORAGE_LOOK: Record<StorageKind, StorageLook> = {
  rack: {
    frame: { tone: "#5b3a27", material: "wood" },
    shelf: { tone: "#5b3a27", material: "wood" },
    back: "#24170f",
    dividers: true,
    lip: false,
    glow: false,
    board: 1,
  },
  cabinet: {
    frame: { tone: "#3e2819", material: "wood" },
    shelf: { tone: "#4a3020", material: "wood" },
    back: "#1c120c",
    dividers: true,
    lip: false,
    glow: false,
    board: 1.35,
  },
  shelving: {
    frame: { tone: "#8a6440", material: "wood" },
    shelf: { tone: "#8a6440", material: "wood" },
    back: "#3a2a1c",
    dividers: true,
    lip: false,
    glow: false,
    board: 0.9,
  },
  fridge: {
    frame: { tone: "#2a2d31", material: "brushed" },
    shelf: { tone: "#b08458", material: "wood" },
    back: "#16181b",
    dividers: false,
    lip: true,
    glow: true,
    board: 0.75,
  },
  wall: {
    frame: { tone: "#2b2a2a", material: "steel" },
    shelf: { tone: "#2b2a2a", material: "steel" },
    back: "#1e1c1b",
    dividers: false,
    lip: false,
    glow: false,
    board: 0.45,
  },
  other: {
    frame: { tone: "#5b3a27", material: "wood" },
    shelf: { tone: "#5b3a27", material: "wood" },
    back: "#24170f",
    dividers: true,
    lip: false,
    glow: false,
    board: 1,
  },
};

/** Centre of a slot's bottle, in the unit's own coordinates (x right, y up, z towards the viewer). */
export function slotPosition(
  row: number,
  col: number,
  rows: number,
  cols: number,
): [number, number, number] {
  return [(col - (cols + 1) / 2) * SLOT, ((rows + 1) / 2 - row) * SLOT, 0];
}

/** Width and height of the unit's front, frame included. */
export function unitSize(rows: number, cols: number): { width: number; height: number } {
  return { width: cols * SLOT + 2 * FRAME, height: rows * SLOT + 2 * FRAME };
}

/** The camera starts this far (radians) round to the side, and a little above, so depth reads at once. */
export const CAMERA_AZIMUTH = 0.22;
export const CAMERA_ELEVATION = 0.11;

/** How far back the camera sits so the whole front is in view, for a given screen aspect ratio. */
export function cameraDistance(rows: number, cols: number, aspect: number): number {
  const { width, height } = unitSize(rows, cols);
  const tan = Math.tan((FOV * Math.PI) / 360);
  const fitHeight = height / 2 / tan;
  // Seen a little from the side, the unit's depth shows next to its front and takes up width too.
  const seenWidth = width * Math.cos(CAMERA_AZIMUTH) + RACK_DEPTH * Math.sin(CAMERA_AZIMUTH);
  const fitWidth = seenWidth / 2 / (tan * Math.max(0.2, aspect));
  return Math.max(fitHeight, fitWidth) * 1.07 + RACK_DEPTH / 2;
}

// ---- The showcase: a bottle leaves its slot and stands on display -------------------------------------------

const smooth = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * t * (t * (t * 6 - 15) + 10); // smootherstep: no visible start or stop
};

/** How far a bottle slides out of its slot before it is clear of the rack. */
export const SLIDE_OUT = BOTTLE_LENGTH + 0.15;

/**
 * The whole "bottle comes out of the rack" movement as a function of one number, `progress`
 * (0 = lying in its slot, 1 = on display). First it slides out along its own axis, then it stands up and
 * glides to the display spot, so the same function plays the movement backwards when it goes home.
 */
export function showcasePhases(progress: number): { slide: number; rise: number; glide: number } {
  return {
    slide: smooth(0, 0.4, progress),
    rise: smooth(0.32, 0.92, progress),
    glide: smooth(0.28, 1, progress),
  };
}

/** How far in front of the camera the bottle stands on display (scene units). Its size on screen does not depend on it. */
export const SHOWCASE_DEPTH = 9;

// ---- The label on a bottle on display ------------------------------------------------------------------------

/** A drawn label, and a photo cropped to fill it, have this shape (width over height): the web's label canvas. */
export const LABEL_ASPECT = 640 / 760;

/** Where the label band sits on a bottle (along its length, from its foot), and how far out from the glass. */
export function labelBand(shape: BottleShape): { from: number; to: number; radius: number } {
  const spec = SHAPES[shape];
  return {
    from: 0.16 * BOTTLE_LENGTH,
    to: Math.min(spec.bodyEnd - 0.04, 0.48) * BOTTLE_LENGTH,
    radius: spec.radius + 0.008,
  };
}

/** A piece of cylinder round the glass: angles as three.js's CylinderGeometry takes them (0 faces +z). */
export interface LabelWrap {
  radius: number;
  thetaStart: number;
  thetaLength: number;
  /** Its foot and top along the bottle, from the bottle's foot. */
  bottom: number;
  top: number;
}

/**
 * How far a printed label wraps round the glass so that its picture keeps its proportions (`aspect`, width over
 * height): the front one centred on the side that faces the viewer, the back one a little smaller and opposite.
 */
export function labelWrap(shape: BottleShape, aspect: number, side: "front" | "back"): LabelWrap {
  const band = labelBand(shape);
  const radius = band.radius + 0.004;
  const height = (band.to - band.from) * (side === "front" ? 1 : 0.84);
  const thetaLength = Math.min(side === "front" ? 2.6 : 2.2, (aspect * height) / radius);
  return {
    radius,
    thetaStart: (side === "front" ? 0 : Math.PI) - thetaLength / 2,
    thetaLength,
    bottom: band.from,
    top: band.from + height,
  };
}

/**
 * The middle of a picture that fills a frame of another shape, as a texture's repeat and offset (uv × repeat +
 * offset): the frame's width over height, `frame`; the picture's, `picture`. `flipY`: the picture's first row is at
 * the top of the frame (a texture uploaded without flipping, as expo-gl does with a file).
 */
export function coverCrop(
  picture: number,
  frame: number,
  flipY = false,
): { repeat: [number, number]; offset: [number, number] } {
  const x = picture > frame ? frame / picture : 1;
  const y = picture > frame ? 1 : picture / frame;
  const offset: [number, number] = [(1 - x) / 2, (1 - y) / 2];
  return flipY
    ? { repeat: [x, -y], offset: [offset[0], offset[1] + y] }
    : { repeat: [x, y], offset };
}
