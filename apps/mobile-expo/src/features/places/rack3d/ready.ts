import type { DrinkPhase, RackUnit } from "@cellr/domain";
import type { PhaseOf } from "../floor-model";
import { wineLine } from "../model";

/**
 * READY GLOW: which bottles of the 3D cellar glow softly in gold, and which wines are greeted once because they became
 * ready since the last visit. Only the app's own ripeness: each wine's phase as the cellar's list reads it (the
 * domain's drinkStatus and assessDrink, on the server), and its own words for it ("At its best", "Ready now"). Plain
 * TypeScript, tested in ready.test.ts.
 *
 * - A bottle glows when its wine is at its best (the phase "peak": "This is the stretch it was made for").
 * - It stays calm where most wines are ready: when more than GLOW_SHARE of a place's bottles are at their best, only
 *   those that became so since the last visit glow; the rest is the place's normal state and stays plain.
 * - Became ready: at its best now, and not yet ready at the last visit (still young, or opening up). A wine that came
 *   into the cellar since then, or the first visit ever, is no news: nothing is greeted.
 * - All that is kept on the phone for it: the ids of the wines that were not yet ready at the last visit (ripening.ts).
 */

/** The phase that glows. */
export const GLOWING: DrinkPhase = "peak";
/** The phases that can still become ready: kept, to tell next time which ones did. */
export const NOT_YET: readonly DrinkPhase[] = ["young", "developing"];
/** Above this part of a place's bottles at their best, only the newly ready ones glow. */
export const GLOW_SHARE = 1 / 3;

/** The wines of these places that are not yet ready: what the next visit compares with. */
export function notYetReady(units: readonly RackUnit[], phaseOf: PhaseOf): string[] {
  const ids = new Set<string>();
  for (const unit of units)
    for (const b of unit.bottles) {
      const phase = phaseOf(b.vintageId);
      if (phase !== undefined && NOT_YET.includes(phase)) ids.add(b.vintageId);
    }
  return [...ids].sort();
}

/**
 * The wines that became ready since the last visit: at their best now, and not yet ready then. Null `before`: no
 * visit is known (the first one, or after a wipe): nothing is news.
 */
export function becameReady(
  units: readonly RackUnit[],
  phaseOf: PhaseOf,
  before: ReadonlySet<string> | null,
): string[] {
  if (!before) return [];
  const ids = new Set<string>();
  for (const unit of units)
    for (const b of unit.bottles)
      if (before.has(b.vintageId) && phaseOf(b.vintageId) === GLOWING) ids.add(b.vintageId);
  return [...ids];
}

/** The bottles of this place that glow: all at their best, or, where most are, only the newly ready ones. */
export function glowingBottles(
  unit: RackUnit,
  phaseOf: PhaseOf,
  newly: ReadonlySet<string>,
): Set<string> {
  const best = unit.bottles.filter((b) => phaseOf(b.vintageId) === GLOWING);
  const calm = best.length <= unit.bottles.length * GLOW_SHARE;
  return new Set(best.filter((b) => calm || newly.has(b.vintageId)).map((b) => b.bottleId));
}

/** The first wine to greet, as the places name it ("Producer · Wine 2019"), and how many more there are. */
export function greetingOf(
  units: readonly RackUnit[],
  newly: readonly string[],
): { vintageId: string; wine: string; more: number } | null {
  for (const unit of units)
    for (const b of unit.bottles)
      if (newly.includes(b.vintageId))
        return {
          vintageId: b.vintageId,
          wine: wineLine(b),
          more: newly.length - 1,
        };
  return null;
}

/** How long the glow breathes after the view opens, and after the last finger left it; still the rest of the time. */
export const BREATH_SECONDS = 4;
export const BREATH_AFTER_TOUCH = 2;
/** One breath of the glow. */
const BREATH_PERIOD = 2.6;
/** How far a breath dims the glow, at its deepest. */
const BREATH_DEPTH = 0.45;

/**
 * How bright the glow is `t` seconds into breathing, with `left` seconds of it to go (or a finger on the view): 1 is
 * its steady light. It starts and ends at 1, so it never jumps when breathing stops.
 */
export function breathLevel(t: number, left: number, touched: boolean): number {
  const fade = touched ? 1 : Math.min(1, Math.max(0, left));
  return 1 - BREATH_DEPTH * fade * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / BREATH_PERIOD));
}
