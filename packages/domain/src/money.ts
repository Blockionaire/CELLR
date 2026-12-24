/**
 * AMOUNTS ARE NEVER ADDED ACROSS CURRENCIES. A household keeps one currency (its settings); a bottle's price is
 * stored with the currency it was entered in, and a looked-up value with the one it was made in. A total, an
 * average, a comparison of worth against paid, or a share of one in the other counts only amounts in the
 * household's currency. An amount without a currency of its own counts as the household's: it was entered for it.
 * What is left out is counted per currency, so a screen can say so in one line. No conversion, no exchange rates.
 *
 * A household that only ever had one currency counts everything, exactly as before.
 */

/** Amounts in another currency than the household's, left out of a total: how many, per currency. */
export interface Uncounted {
  currency: string;
  count: number;
}

/** Whether an amount in `own` (null: none of its own) counts in a total in `currency`. */
export const countsIn = (currency: string, own: string | null | undefined): boolean =>
  own === null || own === undefined || own === currency;

/**
 * The items whose amount counts in a total in `currency`, and how many were left out per other currency (most first,
 * then by code). `currencyOf` names an item's own currency, or null for none.
 */
export function splitByCurrency<T>(
  items: readonly T[],
  currency: string,
  currencyOf: (item: T) => string | null | undefined,
): { counted: T[]; uncounted: Uncounted[] } {
  const counted: T[] = [];
  const left = new Map<string, number>();
  for (const item of items) {
    const own = currencyOf(item);
    if (countsIn(currency, own)) counted.push(item);
    else left.set(own!, (left.get(own!) ?? 0) + 1);
  }
  const uncounted = [...left]
    .map(([code, count]) => ({ currency: code, count }))
    .sort((a, b) => b.count - a.count || a.currency.localeCompare(b.currency));
  return { counted, uncounted };
}
