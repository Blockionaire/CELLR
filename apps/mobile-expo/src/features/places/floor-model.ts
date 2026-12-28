import {
  DRINK_GROUPS,
  WINE_TYPES,
  type DrinkPhase,
  type PlacedBottle,
  type RackUnit,
  type WineType,
} from "@cellr/domain";

/**
 * THE FLOOR PLAN'S RULES (floor-plan.tsx, features/cellar/cellar-racks.tsx), pure so the tests drive them: how far a
 * place leans, how far a finger pushes it, how big a spot is drawn, and what a highlight lights.
 *
 * The lean is the old app's (Wijnkelder's plan of the racks): seen from a little above and to the right, in a gentle
 * perspective. A finger pushes it further, up to MAX_TILT either way, and it springs back when let go.
 */

/** Degrees round the horizontal axis (the top leans away) and the vertical one (the right side comes forward). */
export interface Tilt {
  x: number;
  y: number;
}

/** The old app's lean: perspective 1100, 14° and −13°. */
export const LEAN: Tilt = { x: 14, y: -13 };
export const FLAT: Tilt = { x: 0, y: 0 };
export const PERSPECTIVE = 1100;
/** How far a finger may push the plan, either way, round either axis. */
export const MAX_TILT = 18;
/** Degrees the plan turns for a finger that crosses its whole width. */
const PUSH_PER_WIDTH = 36;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The lean while a finger pushes the plan `dx`, `dy` points from where it began, on a plan `width` points wide. */
export function pushed(rest: Tilt, dx: number, dy: number, width: number): Tilt {
  const w = Math.max(1, width);
  return {
    // a finger that goes up leans the top further away
    x: clamp(rest.x - (dy / w) * PUSH_PER_WIDTH, -MAX_TILT, MAX_TILT),
    y: clamp(rest.y + (dx / w) * PUSH_PER_WIDTH, -MAX_TILT, MAX_TILT),
  };
}

/** The space between two spots, and the sizes a spot is drawn at. */
export const CELL_GAP = 4;
export const MIN_CELL = 8;
export const MAX_CELL = 30;
/** A spot this big or bigger is tapped for its bottle; smaller, the plan as a whole opens the place. */
export const TAP_CELL = 24;

/** How big a spot is drawn so that a place's positions fill `width` (no sideways scroll), within MIN_CELL..MAX_CELL. */
export function cellSize(cols: number, width: number): number {
  const n = Math.max(1, cols);
  return clamp(Math.floor((width + CELL_GAP) / n) - CELL_GAP, MIN_CELL, MAX_CELL);
}

/**
 * How far a finger may stray, in points, from a spot it presses before the press lets go. React Native turns a
 * spot's press area with the plan but leaves out the perspective, so a spot far from the plan's middle is drawn up to
 * about a tenth of that distance away from where its press area is (some 37 points on the outer rows of a rack of 20
 * shelves); the retention covers that, and a little more for the finger.
 */
export function retentionOf(rows: number, cols: number, size: number): number {
  const pitch = size + CELL_GAP;
  const half = (Math.max(rows, cols) * pitch - CELL_GAP) / 2;
  return clamp(Math.ceil(half * RETAIN_SHARE) + RETAIN_FINGER, RETAIN_FINGER * 2, MAX_RETAIN);
}
/** The share of a spot's distance from the middle that the perspective moves it at most (MAX_TILT, PERSPECTIVE). */
const RETAIN_SHARE = 0.12;
const RETAIN_FINGER = 8;
const MAX_RETAIN = 72;

/** What the plan lights: the bottles ready now, or one kind of wine. Null: everything as it is. */
export type Highlight = { kind: "ready" } | { kind: "type"; type: WineType } | null;

/** The stage of ripeness of a vintage, as the cellar's own list knows it; undefined when it does not. */
export type PhaseOf = (vintageId: string) => DrinkPhase | undefined;

/** Null: nothing is highlighted; true: this bottle is lit; false: it is dimmed. */
export function litOf(
  bottle: PlacedBottle,
  highlight: Highlight,
  phaseOf: PhaseOf,
): boolean | null {
  if (!highlight) return null;
  if (highlight.kind === "type") return bottle.type === highlight.type;
  const phase = phaseOf(bottle.vintageId);
  return phase !== undefined && DRINK_GROUPS.ready.includes(phase);
}

/** The highlight chips the places call for: "Ready now" and each kind of wine in them, with how many bottles. */
export interface Highlights {
  /** null: the cellar's list is not there, so ripeness is not known. */
  ready: number | null;
  types: { type: WineType; count: number }[];
}

export function highlightsOf(
  units: readonly RackUnit[],
  phaseOf: PhaseOf,
  phasesKnown: boolean,
): Highlights {
  const types = new Map<WineType, number>();
  let ready = 0;
  for (const unit of units)
    for (const bottle of unit.bottles) {
      types.set(bottle.type, (types.get(bottle.type) ?? 0) + 1);
      if (litOf(bottle, { kind: "ready" }, phaseOf)) ready += 1;
    }
  return {
    ready: phasesKnown ? ready : null,
    types: WINE_TYPES.filter((type) => types.has(type)).map((type) => ({
      type,
      count: types.get(type)!,
    })),
  };
}

/** The same highlight, for a chip that compares them. */
export const sameHighlight = (a: Highlight, b: Highlight): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.kind === b.kind &&
    (a.kind === "ready" || (b.kind === "type" && a.type === b.type)));

/** A highlight that no longer has a chip (its last bottle left) is let go. */
export function stillThere(highlight: Highlight, chips: Highlights): Highlight {
  if (!highlight) return null;
  if (highlight.kind === "ready") return chips.ready ? highlight : null;
  return chips.types.some((c) => c.type === highlight.type) ? highlight : null;
}

/** How many spots the plans may draw together at first; past it only the first place is open. */
export const OPEN_SPOTS = 600;

/** Which places are open before the person opens or closes one: every one, unless together they are too many spots. */
export function openAtFirst(units: readonly RackUnit[]): Set<string> {
  const spots = units.reduce((sum, u) => sum + u.rows * u.cols, 0);
  const open = spots <= OPEN_SPOTS ? units : units.slice(0, 1);
  return new Set(open.map((u) => u.id));
}

/** How many bottles of a place a highlight lights. */
export const litCount = (unit: RackUnit, highlight: Highlight, phaseOf: PhaseOf): number =>
  highlight ? unit.bottles.filter((b) => litOf(b, highlight, phaseOf) === true).length : 0;
