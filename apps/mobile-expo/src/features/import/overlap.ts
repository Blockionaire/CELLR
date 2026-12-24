import {
  normalizeText,
  planWijnkelderImport,
  type CellarItem,
  type WijnkelderBackup,
} from "@cellr/domain";

/**
 * IS THIS CELLAR HERE ALREADY? The server cannot tell a second import from a first one, so the app compares what the
 * backup would put in the cellar (the domain's own planner) with what is in it now (`GET /cellar`), bottle for bottle:
 * by producer, wine and vintage, written the way the catalogue compares names (`normalizeText`). It also sees an
 * import done on the website, on another phone or before a sign-out, which nothing kept on this phone could.
 *
 * It sees bottles that are in the cellar, not what was opened: a backup with only history has nothing to compare.
 */

/** How many bottles of each producer, wine and vintage. */
export type Tally = ReadonlyMap<string, number>;

const keyOf = (producer: string, wine: string, year: number | null) =>
  `${normalizeText(producer)}|${normalizeText(wine)}|${year ?? "nv"}`;

/**
 * The bottles a backup would put in the cellar: not the opened ones. `all`: those too, as the server first puts every
 * bottle in the cellar and only then marks the opened ones.
 */
export function plannedBottles(backup: WijnkelderBackup, all = false): Tally {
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
export function cellarBottles(items: readonly CellarItem[]): Tally {
  const tally = new Map<string, number>();
  for (const item of items) {
    const key = keyOf(item.producer, item.wineName, item.year);
    tally.set(key, (tally.get(key) ?? 0) + item.count);
  }
  return tally;
}

export const total = (tally: Tally): number => [...tally.values()].reduce((sum, n) => sum + n, 0);

/** How many of the planned bottles are in the cellar, beyond those that were there `before`. */
export function present(planned: Tally, now: Tally, before: Tally = new Map()): number {
  let count = 0;
  for (const [key, wanted] of planned)
    count += Math.min(wanted, Math.max(0, (now.get(key) ?? 0) - (before.get(key) ?? 0)));
  return count;
}

/**
 * A backup's fingerprint, to know the same file again: 53 bits over its slimmed text (cyrb53) and its length. Not a
 * secret and not a proof; it only makes the app ask first. The date the old app writes in the file is not in it, so
 * the same cellar saved twice is one file here.
 */
export function fingerprint(backup: WijnkelderBackup): string {
  const text = JSON.stringify(backup);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `${hash.toString(36)}-${text.length.toString(36)}`;
}
