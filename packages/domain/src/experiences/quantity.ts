import { STANDARD_BOTTLE_ML } from "../buying/offers";

/**
 * HOW MANY BOTTLES FOR HOW MANY GUESTS. A bottle pours six glasses at table; over a dinner people drink about
 * half a bottle each across all the wines, less at a reception with one wine, more over a long evening.
 */

export const GATHERINGS = ["dinner", "reception", "long-evening"] as const;
export type Gathering = (typeof GATHERINGS)[number];

/** Bottles per person, across everything poured. */
export const BOTTLES_PER_PERSON: Readonly<Record<Gathering, number>> = {
  dinner: 0.5,
  reception: 0.35,
  "long-evening": 0.75,
};

export interface QuantityPlan {
  guests: number;
  /** Bottles of table wine needed in all. */
  bottles: number;
  /** When the meal has several wines: how many of each, in pouring order. */
  perWine: number[];
}

/**
 * `wines` is how many different wines will be poured (one per course, say). Each is rounded up on its own, so
 * nobody's glass stays empty at the last course; an aperitif or a dessert wine is poured smaller and needs less.
 */
export function bottlesFor(
  guests: number,
  options: { gathering?: Gathering; wines?: number; smallPours?: readonly number[] } = {},
): QuantityPlan {
  const people = Math.max(1, Math.min(500, Math.round(guests)));
  const wines = Math.max(1, Math.min(8, options.wines ?? 1));
  const total = people * BOTTLES_PER_PERSON[options.gathering ?? "dinner"];
  const small = new Set(options.smallPours ?? []);
  // A small pour (dessert wine, aperitif) is about half a share.
  const shares = Array.from({ length: wines }, (_, i) => (small.has(i) ? 0.5 : 1));
  const sum = shares.reduce((a, b) => a + b, 0);
  const perWine = shares.map((share) => Math.max(1, Math.ceil((total * share) / sum - 1e-9)));
  return { guests: people, bottles: perWine.reduce((a, b) => a + b, 0), perWine };
}

/** Whether what is there is enough, and how many are missing. */
export function enoughFor(needed: number, available: number): { enough: boolean; short: number } {
  return { enough: available >= needed, short: Math.max(0, needed - available) };
}

/**
 * How many standard (75 cl) bottles' worth of a wine is free to open: the bottles in the cellar minus the reserved
 * ones, a magnum counting as two and a half bottle as half of one, rounded down (half a bottle short is short).
 * `formats` is how many bottles there are of each size; without it every one of the `count` bottles is 75 cl. Which
 * bottles are reserved is not known here, so they are taken from the largest first: the advice never promises
 * more wine than may be free.
 */
export function standardBottlesFree(
  count: number,
  reserved: number,
  formats?: ReadonlyArray<{ ml: number; count: number }> | null,
): number {
  const whole = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
  const kept = whole(reserved);
  if (!formats || formats.length === 0) {
    const bottles = whole(count);
    return bottles - Math.min(bottles, kept);
  }
  const sizes = formats
    .map((f) => ({
      ml: Number.isFinite(f.ml) && f.ml > 0 ? f.ml : STANDARD_BOTTLE_ML,
      n: whole(f.count),
    }))
    .sort((a, b) => b.ml - a.ml);
  let toSkip = kept;
  let ml = 0;
  for (const size of sizes) {
    const skipped = Math.min(size.n, toSkip);
    toSkip -= skipped;
    ml += (size.n - skipped) * size.ml;
  }
  return Math.floor(ml / STANDARD_BOTTLE_ML + 1e-9);
}
