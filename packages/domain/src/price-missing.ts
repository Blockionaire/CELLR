import type { WineSummary } from "./cellar";
import { notAMaker, type NotAMaker } from "./maker-name";
import { SOLD_WITHOUT_YEAR } from "./price-rounds";

/**
 * WHAT A PRICE LOOK-UP WOULD MISS. A wine under "Gewurztraminer" as its producer, or one without a vintage that should
 * have one, is easily priced as another wine or another year. The page then says so before it looks anything up, and
 * offers to put it right; the person can always look it up as it is. Null when nothing is missing.
 */
export interface PriceMissing {
  /** The producer is no maker's name: what it is instead. */
  maker: NotAMaker | null;
  /** No vintage, for a kind of wine that is sold with one. */
  year: boolean;
}

export function missingForPrice(
  wine: Pick<WineSummary, "producer" | "type">,
  year: number | null,
): PriceMissing | null {
  const maker = notAMaker(wine.producer);
  const noYear = year === null && !SOLD_WITHOUT_YEAR.has(wine.type);
  return maker || noYear ? { maker, year: noYear } : null;
}
