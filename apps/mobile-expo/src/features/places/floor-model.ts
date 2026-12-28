import {
  DRINK_GROUPS,
  WINE_TYPES,
  type DrinkPhase,
  type PlacedBottle,
  type RackUnit,
  type WineType,
} from "@cellr/domain";

/**
 * THE RACKS VIEW'S RULES (floor-plan.tsx, features/cellar/cellar-racks.tsx), pure so the tests drive them: what a
 * highlight lights, which chips the places call for, and which places are open at first. How a place is drawn is
 * front-model.ts.
 */

/** Bottles looked for by name: "Where is it?" of a wine's page (features/cellar/where-screen.tsx). */
export interface TheseBottles {
  kind: "bottles";
  ids: ReadonlySet<string>;
}

/** What the plan lights: the bottles ready now, one kind of wine, or these very ones. Null: everything as it is. */
export type Highlight = { kind: "ready" } | { kind: "type"; type: WineType } | TheseBottles | null;

/** One word for a highlight, the same for as long as it lights the same (floor-plan.tsx: the rings glow up once). */
export function highlightKey(highlight: Highlight): string | null {
  if (highlight === null) return null;
  if (highlight.kind === "ready") return "ready";
  if (highlight.kind === "type") return highlight.type;
  return [...highlight.ids].sort().join(" ");
}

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
  if (highlight.kind === "bottles") return highlight.ids.has(bottle.bottleId);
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
  a === b || (a?.kind === b?.kind && highlightKey(a) === highlightKey(b));

/** A highlight that no longer has a chip (its last bottle left) is let go. */
export function stillThere(highlight: Highlight, chips: Highlights): Highlight {
  if (!highlight) return null;
  if (highlight.kind === "ready") return chips.ready ? highlight : null;
  if (highlight.kind === "bottles") return null; // never a chip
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
