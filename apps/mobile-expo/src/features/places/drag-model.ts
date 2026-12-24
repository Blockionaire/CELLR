import type { PlacedBottle, RackUnit, RackView } from "@cellr/domain";
import type { Cell } from "./model";

/**
 * DRAGGING A BOTTLE TO ANOTHER SPOT, as far as it can be decided without a finger: where the spots are, which one is
 * under the finger, what letting go there does, how fast an edge scrolls, and what the place looks like before the
 * server has answered. Plain TypeScript (drag-model.test.ts); drag.tsx is the finger, the haptics and the motion.
 */

// ---- Where the spots are (spot-map.tsx draws with these same numbers) ---------------------------------------------

/** The web's 44 px round slot (rack-grid.tsx), Apple's minimum target too, 6 points apart. */
export const SPOT = 44;
export const GAP = 6;
export const PITCH = SPOT + GAP;
/** The numbers on the left edge and above the first shelf. */
export const SHELF_NUMBER = 24;
export const COL_NUMBER = 20;
/** The board under a shelf's bottles. */
export const BOARD = { above: 6, height: 3, below: 8 } as const;
export const SHELF_PITCH = SPOT + BOARD.above + BOARD.height + BOARD.below;

export interface Point {
  x: number;
  y: number;
}
export type At = Pick<Cell, "row" | "col">;
type Size = Pick<RackUnit, "rows" | "cols">;

export const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const plus = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });

/** The middle of a spot, in points from the map's own top left corner. */
export const middleOf = ({ row, col }: At): Point => ({
  x: SHELF_NUMBER + (col - 0.5) * PITCH,
  y: COL_NUMBER + (row - 1) * SHELF_PITCH + SPOT / 2,
});

/**
 * The spot under a point of the map, or null outside the spots (the numbers on the edges too). There is no dead space
 * between two spots: a point in a gap or on a board belongs to the spot beside or above it.
 */
export function spotAt(point: Point, { rows, cols }: Size): At | null {
  const col = Math.floor((point.x - SHELF_NUMBER) / PITCH) + 1;
  const row = Math.floor((point.y - COL_NUMBER) / SHELF_PITCH) + 1;
  return row >= 1 && row <= rows && col >= 1 && col <= cols ? { row, col } : null;
}

export const bottleOn = (unit: Pick<RackUnit, "bottles">, at: At): PlacedBottle | null =>
  unit.bottles.find((b) => b.row === at.row && b.col === at.col) ?? null;

/** A part of a place: these shelves and positions, both ends included. */
export interface Part {
  fromRow: number;
  toRow: number;
  fromCol: number;
  toCol: number;
}

/**
 * The part of a place that shows between two points of the map (the screen's corners), with one shelf and one position
 * more on every side, so that the next ones are there before they scroll into view. Null when nothing of it shows.
 */
export function partShown({ rows, cols }: Size, from: Point, to: Point): Part | null {
  const row = (y: number) => Math.floor((y - COL_NUMBER) / SHELF_PITCH) + 1;
  const col = (x: number) => Math.floor((x - SHELF_NUMBER) / PITCH) + 1;
  const part = {
    fromRow: Math.max(1, row(from.y) - 1),
    toRow: Math.min(rows, row(to.y) + 1),
    fromCol: Math.max(1, col(from.x) - 1),
    toCol: Math.min(cols, col(to.x) + 1),
  };
  return part.fromRow <= part.toRow && part.fromCol <= part.toCol ? part : null;
}

export const samePart = (a: Part | null, b: Part | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.fromRow === b.fromRow &&
    a.toRow === b.toRow &&
    a.fromCol === b.fromCol &&
    a.toCol === b.toCol);

/** The free spots of that part: a place of 900 lights only what the screen can show. */
export function freeSpotsIn(unit: RackUnit, part: Part): At[] {
  const taken = new Set(unit.bottles.map((b) => `${b.row}:${b.col}`));
  const free: At[] = [];
  for (let row = part.fromRow; row <= part.toRow; row += 1)
    for (let col = part.fromCol; col <= part.toCol; col += 1)
      if (!taken.has(`${row}:${col}`)) free.push({ row, col });
  return free;
}

/** Where the rack stands on its page, and how wide it shows. Scrolling does not change it. */
export interface Stand extends Point {
  width: number;
}

/** Whether the rack stands elsewhere than before: a line appeared above it or went. Rounding is not a move. */
export const hasShifted = (before: Stand, now: Stand): boolean =>
  Math.abs(before.x - now.x) > 1 ||
  Math.abs(before.y - now.y) > 1 ||
  Math.abs(before.width - now.width) > 1;

/** The size of the map: its numbers, spots and boards. */
export const mapSize = ({ rows, cols }: Size): { width: number; height: number } => ({
  width: SHELF_NUMBER + cols * PITCH,
  height: COL_NUMBER + rows * SHELF_PITCH,
});

/** Whether a spot looks the same as before, so that it is not drawn again after every answer of the server. */
export const sameCell = (a: Cell, b: Cell): boolean =>
  a.row === b.row &&
  a.col === b.col &&
  (a.bottle === b.bottle ||
    (a.bottle !== null &&
      b.bottle !== null &&
      a.bottle.bottleId === b.bottle.bottleId &&
      a.bottle.vintageId === b.bottle.vintageId &&
      a.bottle.type === b.bottle.type &&
      a.bottle.producer === b.bottle.producer &&
      a.bottle.wineName === b.bottle.wineName &&
      a.bottle.year === b.bottle.year));

// ---- Scrolling at an edge -----------------------------------------------------------------------------------------

/** How close to an edge the finger starts the scroll, and its speed at the edge itself, in points a second. */
export const EDGE = 64;
export const EDGE_SPEED = 520;
/** The finger moves this far before an edge scrolls: a bottle lifted near an edge does not run off by itself. */
export const EDGE_ARMED = 10;

/**
 * How fast to scroll with the finger at `at` between two edges: 0 in the middle, slowly at first near an edge, full
 * speed on it and beyond. Negative is back (up, or to the left).
 */
export function edgeSpeed(at: number, from: number, to: number): number {
  const zone = Math.min(EDGE, (to - from) / 4);
  if (zone <= 0) return 0;
  const into = at < from + zone ? at - (from + zone) : at > to - zone ? at - (to - zone) : 0;
  const share = Math.max(-1, Math.min(1, into / zone));
  return EDGE_SPEED * share * Math.abs(share);
}

/** Where a scroll goes, within its content. One that already stands outside it (iOS's insets) is not pulled back. */
export const scrolledTo = (offset: number, by: number, max: number): number =>
  Math.max(Math.min(0, offset), Math.min(Math.max(max, offset), offset + by));

/** A held bottle that was never dragged further than this was only pressed: a tap that took its time. */
export const PRESS_SLACK = 6;
export const wasPress = (farthest: number): boolean => farthest <= PRESS_SLACK;

// ---- Letting go ---------------------------------------------------------------------------------------------------

/** What is sent: a bottle to a free spot, or two bottles of one place that trade theirs. */
export type Drop =
  | { kind: "move"; bottle: PlacedBottle; unitId: string; to: At }
  | { kind: "swap"; bottle: PlacedBottle; unitId: string; from: At; other: PlacedBottle; to: At };

export type LetGo =
  | Drop
  /** Nothing is sent. `noSwap`: a bottle without a place was let go on a taken spot, which cannot trade. */
  | { kind: "back"; why: "noSwap" | null };

/**
 * What letting go does, with the place as it is NOW (it may have been read again during the drag): on a free spot a
 * move, on another bottle a swap, and outside, on its own spot, or when the bottle is gone, nothing.
 */
export function letGo(
  view: Pick<RackView, "units" | "unplaced">,
  unitId: string,
  bottleId: string,
  to: At | null,
): LetGo {
  const back = { kind: "back", why: null } as const;
  const unit = view.units.find((u) => u.id === unitId);
  if (!unit || !to || !fits(unit, to)) return back;
  const here = unit.bottles.find((b) => b.bottleId === bottleId);
  const bottle =
    here ??
    view.unplaced.find((b) => b.bottleId === bottleId) ??
    view.units.flatMap((u) => u.bottles).find((b) => b.bottleId === bottleId);
  if (!bottle) return back;
  const other = bottleOn(unit, to);
  if (!other) return { kind: "move", bottle, unitId, to };
  if (other.bottleId === bottleId) return back;
  if (!here || here.row === null || here.col === null) return { kind: "back", why: "noSwap" };
  return { kind: "swap", bottle, unitId, from: { row: here.row, col: here.col }, other, to };
}

const fits = ({ rows, cols }: Size, { row, col }: At) => row <= rows && col <= cols;

/** Whether the spot under the finger is marked: not its own, and not one it cannot go to. */
export const canLand = (plan: LetGo): plan is Drop => plan.kind !== "back";

/** Why a held bottle does not lift, or null when it does. */
export const heldBack = (now: {
  offline: boolean;
  saving: boolean;
}): "offline" | "saving" | null => (now.offline ? "offline" : now.saving ? "saving" : null);

// ---- The place before the server has answered ---------------------------------------------------------------------

const isAt = (bottle: PlacedBottle | undefined, at: At) =>
  bottle !== undefined && bottle.row === at.row && bottle.col === at.col;

/** Whether an answer of `GET /racks` shows this drop: how one without an answer turns out to have gone through. */
export function arrived(view: Pick<RackView, "units">, drop: Drop): boolean {
  const bottles = view.units.find((u) => u.id === drop.unitId)?.bottles ?? [];
  const find = (id: string) => bottles.find((b) => b.bottleId === id);
  return (
    isAt(find(drop.bottle.bottleId), drop.to) &&
    (drop.kind === "move" || isAt(find(drop.other.bottleId), drop.from))
  );
}

/**
 * The places as they are once this drop went through. Unchanged when it already did, and when they no longer allow it
 * (the bottle is gone, the spot holds another by now): what the server said last is then what is shown.
 */
export function withDrop<V extends RackView>(view: V, drop: Drop): V {
  if (arrived(view, drop)) return view;
  const plan = letGo(view, drop.unitId, drop.bottle.bottleId, drop.to);
  if (plan.kind !== drop.kind) return view;
  if (plan.kind === "swap") {
    if (drop.kind !== "swap" || plan.other.bottleId !== drop.other.bottleId) return view;
    if (plan.from.row !== drop.from.row || plan.from.col !== drop.from.col) return view;
    const spots = new Map([
      [plan.bottle.bottleId, plan.to],
      [plan.other.bottleId, plan.from],
    ]);
    return {
      ...view,
      units: view.units.map((u) =>
        u.id === drop.unitId
          ? { ...u, bottles: u.bottles.map((b) => ({ ...b, ...spots.get(b.bottleId) })) }
          : u,
      ),
    };
  }
  const { bottleId } = plan.bottle;
  const recount = (u: RackUnit, bottles: PlacedBottle[]): RackUnit => {
    const more = bottles.length - u.bottles.length;
    return { ...u, bottles, used: u.used + more, free: u.free - more };
  };
  return {
    ...view,
    unplaced: view.unplaced.filter((b) => b.bottleId !== bottleId),
    units: view.units.map((u) => {
      const others = u.bottles.filter((b) => b.bottleId !== bottleId);
      if (u.id === drop.unitId) return recount(u, [...others, { ...plan.bottle, ...drop.to }]);
      return others.length === u.bottles.length ? u : recount(u, others);
    }),
  };
}

/** A drop that was sent, and when the server said yes (null while it has not). */
export interface SentDrop {
  drop: Drop;
  doneAt: number | null;
}

/**
 * The drops an answer of `readAt` may not know yet: those still on their way, and those the server took after it. They
 * stay on screen until a newer answer comes, also when reading the places again failed.
 */
export const notReadYet = (sent: readonly SentDrop[], readAt: number): readonly SentDrop[] =>
  sent.filter((s) => s.doneAt === null || readAt <= s.doneAt);

/** What the screen shows: the last answer, with every drop it does not know yet. */
export const shownWith = <V extends RackView>(
  view: V,
  sent: readonly SentDrop[],
  readAt: number,
): V => notReadYet(sent, readAt).reduce((shown, s) => withDrop(shown, s.drop), view);
