import { STANDARD_BOTTLE_ML } from "./buying/offers";
import { countsIn } from "./money";

/**
 * WHAT BOTTLES ARE WORTH, for the value of a part of the cellar and for sorting by it. A bottle counts at what it is
 * worth now where that is known, else at what was paid for it, and never at a guess: what cannot be counted is
 * counted as such, so a screen can say what a total leaves out.
 */

/** One bottle in the cellar, as far as its worth goes. */
export interface WorthBottle {
  priceCents: number | null;
  /** The currency the price was entered in; null or absent: the household's (money.ts). */
  currency?: string | null;
  /** The bottle's size in ml; absent: a standard 75 cl bottle. */
  formatMl?: number;
}

/**
 * What one bottle of a vintage is worth now: a looked-up value or the AI's in the currency it was made in, always of
 * one 75 cl bottle; or the household's own, which has no currency of its own (it is the household's).
 */
export interface KnownValue {
  valueCents: number;
  currency?: string | null;
}

export interface Worth {
  /** The bottles that could be counted, added up; null when none could. */
  cents: number | null;
  /** How many bottles that is. */
  counted: number;
  /** Of those: counted at the price paid, because no value of today is known for them. */
  atPrice: number;
  /** Left out: neither a value nor a price is known for these (a price of zero says nothing about worth). */
  unknown: number;
  /** Left out: only an amount in another currency than the household's is known. Never converted (money.ts). */
  otherCurrency: number;
}

/**
 * What these bottles of one vintage are worth together, in the household's currency.
 *
 * A looked-up value is what one 75 cl bottle sells for, and a magnum is not worth two of those: it counts only for
 * 75 cl bottles. The household's own value is what they say one bottle is worth, so it counts for every bottle while
 * they are all of one size; with several sizes it can only be meant for the standard one. A bottle no value fits
 * counts at the price paid for that very bottle.
 */
export function worthOf(
  bottles: readonly WorthBottle[],
  value: KnownValue | null | undefined,
  household: string,
): Worth {
  const sizeOf = (b: WorthBottle) => b.formatMl ?? STANDARD_BOTTLE_ML;
  const oneSize = new Set(bottles.map(sizeOf)).size === 1;
  const own = value != null && (value.currency ?? null) === null;
  const worth: Worth = { cents: null, counted: 0, atPrice: 0, unknown: 0, otherCurrency: 0 };
  for (const b of bottles) {
    const fits = value != null && (sizeOf(b) === STANDARD_BOTTLE_ML || (own && oneSize));
    const priced = b.priceCents !== null && b.priceCents > 0;
    if (fits && countsIn(household, value.currency)) {
      worth.cents = (worth.cents ?? 0) + value.valueCents;
      worth.counted += 1;
    } else if (priced && countsIn(household, b.currency)) {
      worth.cents = (worth.cents ?? 0) + b.priceCents!;
      worth.counted += 1;
      worth.atPrice += 1;
    } else if (fits || priced) worth.otherCurrency += 1;
    else worth.unknown += 1;
  }
  return worth;
}

/** Several vintages together. An item without one (an older server) says nothing: the sum is null then. */
export function addWorth(worths: readonly (Worth | undefined)[]): Worth | null {
  const sum: Worth = { cents: null, counted: 0, atPrice: 0, unknown: 0, otherCurrency: 0 };
  for (const w of worths) {
    if (!w) return null;
    if (w.cents !== null) sum.cents = (sum.cents ?? 0) + w.cents;
    sum.counted += w.counted;
    sum.atPrice += w.atPrice;
    sum.unknown += w.unknown;
    sum.otherCurrency += w.otherCurrency;
  }
  return sum;
}
