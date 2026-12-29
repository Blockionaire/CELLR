import type { CellarItem, WineSummary } from "./cellar";

/**
 * WHICH YEARS OF A WINE THE HOUSEHOLD HAS, beside a wine that is suggested for a label. A wine is one wine with all its
 * years, so a label of 2019 may well be suggested a wine of which only the 2016 is there: that is said ("you have this
 * wine, from 2016"), so that nobody takes the bottle in hand for one they have already.
 */
export type WineYears = ReadonlyMap<string, ReadonlyMap<number | null, number>>;

/** The bottles in the cellar per wine and year; null is a wine without a year. */
export function wineYearsOf(
  items: readonly Pick<CellarItem, "wineId" | "year" | "count">[],
): WineYears {
  const years = new Map<string, Map<number | null, number>>();
  for (const { wineId, year, count } of items) {
    if (count <= 0) continue;
    const of = years.get(wineId) ?? new Map<number | null, number>();
    years.set(wineId, of.set(year, (of.get(year) ?? 0) + count));
  }
  return years;
}

export type HaveIt =
  /** This very year is there. */
  | { kind: "same"; year: number | null; bottles: number }
  /** Only other years are: the year of this label is put beside them. */
  | { kind: "other"; year: number | null; years: readonly (number | null)[] }
  /** The year of this bottle is not known yet. */
  | { kind: "unknown"; years: readonly (number | null)[] };

/** What there is of this wine beside a bottle of `year` (undefined: not known); null when there is none of it. */
export function haveIt(
  years: WineYears,
  wineId: string,
  year: number | null | undefined,
): HaveIt | null {
  const of = years.get(wineId);
  if (!of || of.size === 0) return null;
  const there = [...of.keys()].sort((a, b) => (b ?? 0) - (a ?? 0));
  if (year === undefined) return { kind: "unknown", years: there };
  const bottles = of.get(year);
  return bottles ? { kind: "same", year, bottles } : { kind: "other", year, years: there };
}

/** The wines in the order they were suggested, but one of which this very year is there before the others. */
export function sameYearFirst<W extends Pick<WineSummary, "id">>(
  wines: readonly W[],
  years: WineYears,
  year: number | null | undefined,
): W[] {
  const has = (wine: W) => haveIt(years, wine.id, year)?.kind === "same";
  return [...wines.filter(has), ...wines.filter((w) => !has(w))];
}
