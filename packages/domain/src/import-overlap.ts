import { normalizeText, type CellarItem } from "./cellar";
import { planWijnkelderImport, type WijnkelderBackup } from "./wijnkelder-import";

/**
 * IS THIS CELLAR HERE ALREADY? The server knows a file it brought over before (migration 0091), but not one from before
 * that, nor bottles that were typed in by hand. So the website and the app also compare what a backup would put in the
 * cellar (the planner) with what is in it now (`GET /cellar`), bottle for bottle: by producer, wine and vintage, written
 * the way the catalogue compares names (`normalizeText`).
 *
 * It sees bottles that are in the cellar, not what was opened: a backup with only history has nothing to compare.
 */

/** How many bottles of each producer, wine and vintage. */
export type BottleTally = ReadonlyMap<string, number>;

const keyOf = (producer: string, wine: string, year: number | null) =>
  `${normalizeText(producer)}|${normalizeText(wine)}|${year ?? "nv"}`;

/**
 * The bottles a backup would put in the cellar: not the opened ones. `all`: those too, as the server first puts every
 * bottle in the cellar and only then marks the opened ones.
 */
export function plannedBottles(backup: WijnkelderBackup, all = false): BottleTally {
  const plan = planWijnkelderImport(backup);
  const wines = new Map(plan.wines.map((w) => [w.key, w]));
  const tally = new Map<string, number>();
  for (const bottle of plan.bottles) {
    if (!all && bottle.status !== "in_cellar") continue;
    const wine = wines.get(bottle.wineKey)!;
    const key = keyOf(wine.producer, wine.name, bottle.year);
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  return tally;
}

/** The bottles in the cellar now. */
export function cellarBottles(
  items: readonly Pick<CellarItem, "producer" | "wineName" | "year" | "count">[],
): BottleTally {
  const tally = new Map<string, number>();
  for (const item of items) {
    const key = keyOf(item.producer, item.wineName, item.year);
    tally.set(key, (tally.get(key) ?? 0) + item.count);
  }
  return tally;
}

export const bottlesTotal = (tally: BottleTally): number =>
  [...tally.values()].reduce((sum, n) => sum + n, 0);

/** How many of the planned bottles are in the cellar, beyond those that were there `before`. */
export function bottlesPresent(
  planned: BottleTally,
  now: BottleTally,
  before: BottleTally = new Map(),
): number {
  let count = 0;
  for (const [key, wanted] of planned)
    count += Math.min(wanted, Math.max(0, (now.get(key) ?? 0) - (before.get(key) ?? 0)));
  return count;
}
