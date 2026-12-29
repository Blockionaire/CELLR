import { rack3d, type PlacedBottle, type RackUnit, type WineType } from "@cellr/domain";
import type { Cooler } from "../templates";

/**
 * ONE PLACE AS A 3D SCENE, in plain numbers (no three.js here, so every rule is tested under Node). The geometry is the
 * web's own (`rack3d` in @cellr/domain: a slot is one unit wide, a bottle lies on its side with its neck towards the
 * viewer), drawn from the same place data the map reads: the kind, the shelves, the positions and the bottles on them.
 *
 * Coordinates: x to the right, y up, z towards the viewer; the middle of the front is (0, 0, 0).
 */

const { SLOT, FRAME, BOTTLE_LENGTH, RACK_DEPTH, SHAPES, STORAGE_LOOK, slotPosition } = rack3d;

export type BoardMaterial =
  | "frame"
  | "shelf"
  | "back"
  | "lip"
  | "glow"
  // a wine cooler's (templates.ts): its glass door, its displays with what a zone is set to, and the worktop it is
  // built in under
  | "glass"
  | "display"
  | "digit"
  | "stone";

/** A box of the furniture: its middle and its size along x, y and z. */
export interface Board {
  material: BoardMaterial;
  at: readonly [number, number, number];
  size: readonly [number, number, number];
  /**
   * A cooler's door (its glass pane, or a solid one standing open): drawn, but never in the way of a tap. A door
   * never stands where a bottle is taken out (as on the website: storage3d, "glass and solid doors are not part of
   * what a tap can hit").
   */
  door?: true;
}

export interface SceneBottle {
  bottleId: string;
  vintageId: string;
  row: number;
  col: number;
  type: WineType;
  shape: rack3d.BottleShape;
  /** The middle of the bottle (it lies along z, neck forward, from z = -length/2 to z = +length/2). */
  at: readonly [number, number, number];
  bottle: PlacedBottle;
}

/**
 * AN EMPTY SPOT, drawn as a see-through bottle where a bottle would lie (the website's quick-add placeholder,
 * apps/web .../three/ghost-bottle.ts: the outline of a Bordeaux bottle, pale glass): tapped, it opens the sheet that puts
 * a bottle there (fill-spot-sheet.tsx). Drawn only where a bottle can be added (with a connection).
 */
export interface SceneGhost {
  row: number;
  col: number;
  /** The middle of where a bottle lies in this spot, as SceneBottle.at. */
  at: readonly [number, number, number];
}

/** The shape a ghost is drawn and hit-tested as: the website's placeholder. */
export const GHOST_SHAPE: rack3d.BottleShape = "bordeaux";

/**
 * How see-through the ghosts are: quiet, so the real bottles stay what the eye goes to. The more of them there are, the
 * fainter each is, so a mostly empty place of 200 spots reads as furniture with glass in it, not a wall of glass: that
 * is why there is no switch to hide them (the place's Racks view stays the plain way in, too).
 */
export function ghostOpacity(count: number): number {
  const most = 0.22;
  const least = 0.11;
  if (count <= 12) return most;
  if (count >= 200) return least;
  return most - ((most - least) * (count - 12)) / (200 - 12);
}

/** A spot's key, for a ghost or a bottle: "row:col". */
export const spotKey = (row: number, col: number): string => `${row}:${col}`;

/**
 * How finely the bottles are drawn: `full` while a place is small enough to look at bottle by bottle; `light` for a
 * big place (a 30 by 30 rack is 900 bottles): fewer sides and a coarser profile, which at that distance looks the same.
 */
export type Detail = "full" | "light";

/** Up to this many spots, bottles are drawn in full. */
export const FULL_DETAIL_SPOTS = 144;

export interface RackScene {
  unitId: string;
  rows: number;
  cols: number;
  kind: RackUnit["kind"];
  boards: Board[];
  bottles: SceneBottle[];
  /** Every spot of the place without a bottle, top to bottom, left to right. */
  ghosts: SceneGhost[];
  /** The box around the furniture (the bottles lie inside it). */
  bounds: { min: [number, number, number]; max: [number, number, number] };
  detail: Detail;
  /** A wine cooler built on the website: its body's colour and its light. Null: the place as its kind. */
  shell: Pick<Cooler, "tone" | "light"> | null;
}

export const detailFor = (rows: number, cols: number): Detail =>
  rows * cols <= FULL_DETAIL_SPOTS ? "full" : "light";

/** A bottle's spot is drawn only when it is one of the place's own spots. */
const onPlace = (
  b: PlacedBottle,
  rows: number,
  cols: number,
): b is PlacedBottle & {
  row: number;
  col: number;
} =>
  b.row !== null &&
  b.col !== null &&
  Number.isInteger(b.row) &&
  Number.isInteger(b.col) &&
  b.row >= 1 &&
  b.row <= rows &&
  b.col >= 1 &&
  b.col <= cols;

/** The furniture of a place, as the web's legacy 3D view builds it (sides, top, bottom, back, shelves, dividers). */
export function boardsOf(
  kind: RackUnit["kind"],
  rows: number,
  cols: number,
  cooler: Cooler | null = null,
): Board[] {
  // a cooler has a cooler's slide-out shelves with their metal edge, whatever kind it was filed under
  const look = cooler ? STORAGE_LOOK.fridge : STORAGE_LOOK[kind];
  const t = FRAME * look.board;
  const innerW = cols * SLOT;
  const innerH = rows * SLOT;
  const outerW = innerW + 2 * t;
  const depth = RACK_DEPTH;
  const z = 0;
  const boards: Board[] = [
    { material: "frame", at: [-(innerW / 2 + t / 2), 0, z], size: [t, innerH + 2 * t, depth] },
    { material: "frame", at: [innerW / 2 + t / 2, 0, z], size: [t, innerH + 2 * t, depth] },
    { material: "frame", at: [0, innerH / 2 + t / 2, z], size: [outerW, t, depth] },
    { material: "frame", at: [0, -(innerH / 2 + t / 2), z], size: [outerW, t, depth] },
    { material: "back", at: [0, 0, -(depth / 2 + t / 4)], size: [outerW, innerH + 2 * t, t / 2] },
  ];
  // A shelf between two rows, thin enough to stay clear of the widest bottle (a champagne) above and below it.
  const shelfThickness = Math.min(t * 0.45, SHELF_ROOM);
  const zoneEnds = new Set((cooler?.zones ?? []).slice(0, -1).map((zone) => zone.toRow));
  for (let r = 1; r < rows; r += 1) {
    const y = innerH / 2 - r * SLOT;
    if (zoneEnds.has(r)) {
      const below = cooler!.zones.find((zone) => zone.fromRow === r + 1);
      boards.push(...zoneBar(y, innerW, depth, cooler!, below?.targetTempC ?? null));
      continue;
    }
    boards.push({ material: "shelf", at: [0, y, z], size: [innerW, shelfThickness, depth] });
    if (look.lip)
      boards.push({
        material: "lip",
        at: [0, y, depth / 2 - 0.02],
        size: [innerW, shelfThickness * 1.6, 0.04],
      });
  }
  if (look.dividers)
    for (let c = 1; c < cols; c += 1) {
      const x = -innerW / 2 + c * SLOT;
      boards.push({
        material: "shelf",
        at: [x, 0, -depth * 0.05],
        size: [DIVIDER, innerH, depth * 0.9],
      });
    }
  if (cooler) return [...boards, ...coolerShell(innerW, innerH, t, depth, cooler)];
  if (look.glow)
    boards.push({
      material: "glow",
      // just under the top board, clear of the top row of bottles (at most SLOT/2 - WIDEST below it)
      at: [0, innerH / 2 - 0.02, depth / 2 - 0.12],
      size: [innerW * 0.9, 0.03, 0.04],
    });
  return boards;
}

// ---- What a zone is set to, on its display ----------------------------------------------------------------------------

/**
 * The seven strokes of a figure on a display, as fractions of its box: the middle and the size, y up. In the order a
 * (top), b, c (right, down), d (bottom), e, f (left, up), g (middle).
 */
const STROKE = 0.2;
const STROKES: readonly (readonly [x: number, y: number, w: number, h: number])[] = [
  [0, 0.5, 1, STROKE],
  [0.5, 0.25, STROKE, 0.5],
  [0.5, -0.25, STROKE, 0.5],
  [0, -0.5, 1, STROKE],
  [-0.5, -0.25, STROKE, 0.5],
  [-0.5, 0.25, STROKE, 0.5],
  [0, 0, 1, STROKE],
];
/** Which strokes are lit (a = 0 to g = 6). */
const LIT: Readonly<Record<string, readonly number[]>> = {
  "0": [0, 1, 2, 3, 4, 5],
  "1": [1, 2],
  "2": [0, 1, 6, 4, 3],
  "3": [0, 1, 6, 2, 3],
  "4": [5, 6, 1, 2],
  "5": [0, 5, 6, 2, 3],
  "6": [0, 5, 6, 4, 2, 3],
  "7": [0, 1, 2],
  "8": [0, 1, 2, 3, 4, 5, 6],
  "9": [0, 1, 2, 3, 5, 6],
  "-": [6],
  "°": [0, 1, 5, 6],
};
/** How wide a figure is for its height, and how far the next one stands from it for its width. */
const FIGURE = { wide: 0.46, step: 1.65 };

/** "12.5°": what a display says of a setting, in whole and half degrees; null when nothing is known of it. */
export const displayText = (targetTempC: number | null): string | null =>
  targetTempC === null || !Number.isFinite(targetTempC)
    ? null
    : `${Math.round(targetTempC * 2) / 2}°`;

/**
 * A display in the front of a cooler: a dark plate, and on it what its zone is SET to (never a reading), in the strokes
 * of a real one. A zone without a setting, or a cooler without zones, leaves it dark: nothing is made up.
 */
function displayAt(
  at: readonly [number, number, number],
  room: number,
  height: number,
  targetTempC: number | null,
): Board[] {
  const [x, y, z] = at;
  const w = Math.min(room * 0.4, height * 4);
  const h = Math.min(height, w * 0.5);
  const out: Board[] = [{ material: "display", at, size: [w, h, 0.012] }];
  const text = displayText(targetTempC);
  if (text === null) return out;
  const figures = [...text].filter((c) => c !== ".");
  // as tall as the plate allows, and never wider than it
  const across = (figures.length - 1) * FIGURE.step + 1 + STROKE;
  const tall = Math.min(h * 0.7, (w * 0.86) / (across * FIGURE.wide));
  const wide = tall * FIGURE.wide;
  const front = z + 0.008;
  const left = x - ((figures.length - 1) * FIGURE.step * wide) / 2;
  figures.forEach((figure, i) => {
    const cx = left + i * FIGURE.step * wide;
    for (const stroke of LIT[figure] ?? []) {
      const [sx, sy, sw, sh] = STROKES[stroke]!;
      // a stroke is as thick lying as standing
      out.push({
        material: "digit",
        at: [cx + sx * wide, y + sy * tall, front],
        size: [
          sw === STROKE ? STROKE * wide : sw * wide,
          sh === STROKE ? STROKE * wide : sh * tall,
          0.006,
        ],
      });
    }
  });
  const point = text.indexOf(".");
  if (point > 0)
    out.push({
      material: "digit",
      at: [left + (point - 0.5) * FIGURE.step * wide, y - tall / 2, front],
      size: [STROKE * wide, STROKE * wide, 0.006],
    });
  return out;
}

/**
 * Between two zones of a cooler: an insulated bar as thick as the room between two bottles allows, the display of the
 * zone below in its front and a light strip along its underside for that zone.
 */
function zoneBar(
  y: number,
  innerW: number,
  depth: number,
  cooler: Cooler,
  below: number | null,
): Board[] {
  const h = SHELF_ROOM * 0.95;
  const out: Board[] = [
    { material: "frame", at: [0, y, 0], size: [innerW, h, depth] },
    // within the bar: taller, it would stand before the bottles above and below it
    ...displayAt([0, y, depth / 2 + 0.006], innerW, h * 0.9, below),
  ];
  if (cooler.light !== "none")
    out.push({
      material: "glow",
      at: [0, y - h / 2 + 0.012, depth / 2 - 0.04],
      size: [innerW * 0.9, 0.02, 0.03],
    });
  return out;
}

/**
 * A cooler's body round the shelves, as the website's (storage3d/families.ts, shell "cooler"): a head with its
 * display, a foot, the light under the top, a glass door with its handle (a solid door standing open), and built in,
 * a stone worktop over it.
 */
function coolerShell(
  innerW: number,
  innerH: number,
  t: number,
  depth: number,
  cooler: Cooler,
): Board[] {
  const outerW = innerW + 2 * t;
  const headH = 0.32 * SLOT;
  const footH = 0.18 * SLOT;
  const topY = innerH / 2 + t;
  const out: Board[] = [
    { material: "frame", at: [0, topY + headH / 2, 0], size: [outerW, headH, depth] },
    // the zone at the top; without zones there is nothing to say
    ...displayAt(
      [0, topY + headH / 2, depth / 2 + 0.006],
      outerW,
      headH * 0.5,
      cooler.zones[0]?.targetTempC ?? null,
    ),
    {
      material: "frame",
      at: [0, -(innerH / 2 + t + footH / 2), -depth * 0.03],
      size: [outerW * 0.96, footH, depth * 0.94],
    },
  ];
  if (cooler.light !== "none")
    out.push({
      material: "glow",
      at: [0, innerH / 2 - 0.02, depth / 2 - 0.12],
      size: [innerW * 0.9, 0.03, 0.04],
    });
  if (cooler.door === "glass")
    out.push(
      {
        material: "glass",
        at: [0, 0, depth / 2 + 0.04],
        size: [innerW + t, innerH + t, 0.02],
        door: true,
      },
      cooler.builtIn
        ? // a built-in cooler opens from a handle along the top of its door
          {
            material: "lip",
            at: [0, innerH / 2 - 0.08, depth / 2 + 0.09],
            size: [innerW * 0.4, 0.05, 0.05],
            door: true,
          }
        : {
            material: "lip",
            at: [innerW / 2 + t / 2, 0, depth / 2 + 0.09],
            size: [0.05, innerH * 0.4, 0.05],
            door: true,
          },
    );
  if (cooler.door === "solid") {
    // A solid door would hide every bottle, so it stands open. Swung out to 90 degrees, as the website draws it, the
    // leaf of a wide cooler reaches as far forward as the cooler is wide, into where the camera comes when it turns
    // and comes close. So here it is folded right back against the hinge side: never in front of a bottle, never
    // toward the camera (rack3d.test.ts walks the camera's whole range), its handle on its outer face.
    const leaf = outerW;
    const x = -(outerW / 2 + 0.06);
    out.push(
      {
        material: "frame",
        at: [x, 0, depth / 2 - leaf / 2],
        size: [0.1, innerH + 2 * t, leaf],
        door: true,
      },
      {
        material: "lip",
        at: [x - 0.08, 0, depth / 2 - leaf + 0.2],
        size: [0.05, Math.min(innerH * 0.4, 2), 0.05],
        door: true,
      },
    );
  }
  if (cooler.builtIn)
    out.push({
      material: "stone",
      at: [0, topY + headH + 0.06 * SLOT, 0.06],
      size: [outerW + 0.6, 0.12 * SLOT, depth + 0.25],
    });
  return out;
}

/** The widest bottle's radius: what is left between two neighbouring bottles is for shelves and dividers. */
const WIDEST = Math.max(...Object.values(SHAPES).map((s) => s.radius));
/** Room between two neighbouring bottles (both sides of a board together). */
const SHELF_ROOM = SLOT - 2 * WIDEST;
/** A divider between two positions, a little thinner than that room. */
const DIVIDER = SHELF_ROOM * 0.7;

export function rackScene(unit: RackUnit, cooler: Cooler | null = null): RackScene {
  const rows = Math.max(1, unit.rows);
  const cols = Math.max(1, unit.cols);
  const boards = boardsOf(unit.kind, rows, cols, cooler);
  const bottles: SceneBottle[] = [];
  const seen = new Set<string>();
  for (const b of unit.bottles) {
    if (!onPlace(b, rows, cols)) continue;
    // one bottle per spot is drawn: the map shows the first one too
    const key = `${b.row}:${b.col}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [x, y] = slotPosition(b.row, b.col, rows, cols);
    bottles.push({
      bottleId: b.bottleId,
      vintageId: b.vintageId,
      row: b.row,
      col: b.col,
      type: b.type,
      // the 3D shapes: the 2D ones, and a Port bottle for a fortified wine (rack3d.shapeOf)
      shape: rack3d.shapeOf(b.type),
      at: [x, y, 0],
      bottle: b,
    });
  }
  const ghosts: SceneGhost[] = [];
  for (let row = 1; row <= rows; row += 1)
    for (let col = 1; col <= cols; col += 1) {
      if (seen.has(`${row}:${col}`)) continue;
      const [x, y] = slotPosition(row, col, rows, cols);
      ghosts.push({ row, col, at: [x, y, 0] });
    }
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const board of boards)
    for (let i = 0; i < 3; i += 1) {
      min[i] = Math.min(min[i]!, board.at[i]! - board.size[i]! / 2);
      max[i] = Math.max(max[i]!, board.at[i]! + board.size[i]! / 2);
    }
  return {
    unitId: unit.id,
    rows,
    cols,
    kind: unit.kind,
    boards,
    bottles,
    ghosts,
    bounds: { min, max },
    detail: detailFor(rows, cols),
    shell: cooler ? { tone: cooler.tone, light: cooler.light } : null,
  };
}

/** A bottle's box, as it lies in its spot: what a tap is tested against. A ghost's is its Bordeaux outline's. */
export function bottleBox(b: Pick<SceneBottle, "at"> & { shape?: rack3d.BottleShape }): {
  min: [number, number, number];
  max: [number, number, number];
} {
  const r = SHAPES[b.shape ?? GHOST_SHAPE].radius;
  const [x, y, z] = b.at;
  const half = BOTTLE_LENGTH / 2;
  return {
    min: [x - r, y - r, z - half],
    max: [x + r, y + r, z + half],
  };
}
