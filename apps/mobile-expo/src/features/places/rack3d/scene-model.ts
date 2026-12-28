import { rack3d, type PlacedBottle, type RackUnit, type WineType } from "@cellr/domain";

/**
 * ONE PLACE AS A 3D SCENE, in plain numbers (no three.js here, so every rule is tested under Node). The geometry is the
 * web's own (`rack3d` in @cellr/domain: a slot is one unit wide, a bottle lies on its side with its neck towards the
 * viewer), drawn from the same place data the map reads: the kind, the shelves, the positions and the bottles on them.
 *
 * Coordinates: x to the right, y up, z towards the viewer; the middle of the front is (0, 0, 0).
 */

const { SLOT, FRAME, BOTTLE_LENGTH, RACK_DEPTH, SHAPES, STORAGE_LOOK, slotPosition } = rack3d;

export type BoardMaterial = "frame" | "shelf" | "back" | "lip" | "glow";

/** A box of the furniture: its middle and its size along x, y and z. */
export interface Board {
  material: BoardMaterial;
  at: readonly [number, number, number];
  size: readonly [number, number, number];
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
  /** The box around the furniture (the bottles lie inside it). */
  bounds: { min: [number, number, number]; max: [number, number, number] };
  detail: Detail;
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
export function boardsOf(kind: RackUnit["kind"], rows: number, cols: number): Board[] {
  const look = STORAGE_LOOK[kind];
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
  for (let r = 1; r < rows; r += 1) {
    const y = innerH / 2 - r * SLOT;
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
  if (look.glow)
    boards.push({
      material: "glow",
      // just under the top board, clear of the top row of bottles (at most SLOT/2 - WIDEST below it)
      at: [0, innerH / 2 - 0.02, depth / 2 - 0.12],
      size: [innerW * 0.9, 0.03, 0.04],
    });
  return boards;
}

/** The widest bottle's radius: what is left between two neighbouring bottles is for shelves and dividers. */
const WIDEST = Math.max(...Object.values(SHAPES).map((s) => s.radius));
/** Room between two neighbouring bottles (both sides of a board together). */
const SHELF_ROOM = SLOT - 2 * WIDEST;
/** A divider between two positions, a little thinner than that room. */
const DIVIDER = SHELF_ROOM * 0.7;

export function rackScene(unit: RackUnit): RackScene {
  const rows = Math.max(1, unit.rows);
  const cols = Math.max(1, unit.cols);
  const boards = boardsOf(unit.kind, rows, cols);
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
    bounds: { min, max },
    detail: detailFor(rows, cols),
  };
}

/** A bottle's box, as it lies in its spot: what a tap is tested against. */
export function bottleBox(b: SceneBottle): {
  min: [number, number, number];
  max: [number, number, number];
} {
  const r = SHAPES[b.shape].radius;
  const [x, y, z] = b.at;
  const half = BOTTLE_LENGTH / 2;
  return {
    min: [x - r, y - r, z - half],
    max: [x + r, y + r, z + half],
  };
}
