/**
 * AMOUNTS ARE NEVER ADDED ACROSS CURRENCIES. A household keeps one currency (its settings); a bottle's price is
 * stored with the currency it was entered in, and a looked-up value with the one it was made in. A total, an
 * average, a comparison of worth against paid, or a share of one in the other counts only amounts in the
 * household's currency. An amount without a currency of its own counts as the household's: it was entered for it.
 * What is left out is counted per currency, so a screen can say so in one line. No conversion, no exchange rates.
 *
 * A household that only ever had one currency counts everything, exactly as before.
 */

import { formatMoney } from "./format";

/** Amounts in another currency than the household's, left out of a total: how many, per currency. */
export interface Uncounted {
  currency: string;
  count: number;
}

/** Whether an amount in `own` (null: none of its own) counts in a total in `currency`. */
export const countsIn = (currency: string, own: string | null | undefined): boolean =>
  own === null || own === undefined || own === currency;

/** Whether a price was entered. Zero is not one: a present is not a cheap bottle, nor one that gained all it is worth. */
export const hasPrice = <T extends { priceCents: number | null }>(
  b: T,
): b is T & { priceCents: number } => b.priceCents !== null && b.priceCents > 0;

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

/**
 * Worth against paid, as a share of what was paid ((worth − paid) / paid): null unless both are known, paid is above
 * zero and both are in the same currency. A worth in SEK is never compared with a price in EUR.
 */
export function worthAgainstPaid(
  worth: { cents: number | null; currency: string | null },
  paid: { cents: number | null; currency: string | null },
): number | null {
  if (worth.cents === null || paid.cents === null || paid.cents <= 0) return null;
  if (worth.currency !== null && paid.currency !== null && worth.currency !== paid.currency)
    return null;
  return (worth.cents - paid.cents) / paid.cents;
}

/**
 * One bottle's own price as a person reads it, in the currency it was entered in (the household's when it has none of
 * its own): a bottle bought for SEK 200 shows "SEK 200" in a household that now keeps euros. Null without a price.
 */
export function bottlePrice(
  bottle: { priceCents: number | null; currency?: string | null },
  household: string | null,
  locale: string,
): string | null {
  return bottle.priceCents === null
    ? null
    : formatMoney(bottle.priceCents, bottle.currency ?? household, locale);
}

/**
 * Where an editor of the price of all bottles of a wine starts. An edited price is saved in the household's currency,
 * so a price is offered only when every bottle shares it AND it is in that currency: an amount in another currency
 * never sits next to the household's symbol. Otherwise the field starts empty, as when the prices differ, and saving it
 * empty leaves every price (and its currency) as it is (`keepWhenEmpty`). `otherCurrency` names the currency of a
 * price every bottle shares in another currency, so the editor can say why the field is empty.
 */
export function purchasePriceStart(
  bottles: readonly { priceCents: number | null; currency?: string | null }[],
  currency: string | null,
): { cents: number | null; keepWhenEmpty: boolean; otherCurrency: string | null } {
  const first = bottles[0];
  if (first === undefined) return { cents: null, keepWhenEmpty: false, otherCurrency: null };
  // A price without a currency of its own is in the household's (countsIn).
  const own = (b: { currency?: string | null }) => b.currency ?? currency;
  const shared = bottles.every(
    (b) => b.priceCents === first.priceCents && (b.priceCents === null || own(b) === own(first)),
  );
  if (!shared) return { cents: null, keepWhenEmpty: true, otherCurrency: null };
  if (first.priceCents === null) return { cents: null, keepWhenEmpty: false, otherCurrency: null };
  return currency === null || countsIn(currency, first.currency)
    ? { cents: first.priceCents, keepWhenEmpty: false, otherCurrency: null }
    : { cents: null, keepWhenEmpty: true, otherCurrency: first.currency ?? null };
}
