import { STANDARD_BOTTLE_ML } from "./buying/offers";
import { countsIn } from "./money";

/**
 * WHAT BOTTLES ARE WORTH: the one rule behind every total of worth, in the cellar's list (the value of a selection,
 * the order by worth) and in Insights, now and over time.
 *
 * - A looked-up value is what one 75 cl bottle sells for. A magnum is not worth two of those, nor a half bottle half
 *   of one: it counts for 75 cl bottles only.
 * - The household's own value is what they say one bottle of theirs is worth. It counts for all their bottles of that
 *   vintage while those are of one size, whatever size; with several sizes it can only be meant for the 75 cl ones.
 * - A price paid is never worth: what a bottle cost says what it cost.
 * - What has no value is left out and counted, so that a screen can say what a total leaves out.
 */

/** One bottle, as far as its worth goes. */
export interface WorthBottle {
  /** The bottle's size in ml; absent: a standard 75 cl bottle. */
  formatMl?: number | null | undefined;
}

/** What one bottle of a vintage is worth now, where that is known. */
export interface KnownValue {
  valueCents: number;
  /** A looked-up value's: the currency it was made in. Null or absent: the household's own value, in its currency. */
  currency?: string | null;
}

/** What a total of worth leaves out, in bottles. */
export interface LeftOut {
  /** No value is known that fits these. */
  unknown: number;
  /** Their value is only known in another currency than the household's; never converted (money.ts). */
  otherCurrency: number;
}

export interface Worth extends LeftOut {
  /** The bottles that could be counted, added up; null when none could. */
  cents: number | null;
  /** How many bottles that is. */
  counted: number;
  /** The value behind it is the household's own, not a looked-up one. Said only when it is so; never of a sum. */
  own?: true;
}

/** The household's own value has no currency of its own; a looked-up one always does. */
const isOwn = (value: KnownValue): boolean => (value.currency ?? null) === null;

/** For each of these bottles of one vintage: whether the value of that vintage is a value of this very bottle. */
export function valueFits(bottles: readonly WorthBottle[], own: boolean): boolean[] {
  const sizes = bottles.map((b) => b.formatMl ?? STANDARD_BOTTLE_ML);
  const oneSize = new Set(sizes).size === 1;
  return sizes.map((ml) => ml === STANDARD_BOTTLE_ML || (own && oneSize));
}

/** What these bottles of one vintage are worth, one by one, in the household's currency; or why one is left out. */
export function worthEach(
  bottles: readonly WorthBottle[],
  value: KnownValue | null | undefined,
  household: string,
): Array<number | keyof LeftOut> {
  if (!value) return bottles.map(() => "unknown");
  const counts = countsIn(household, value.currency);
  return valueFits(bottles, isOwn(value)).map((fits) =>
    !fits ? "unknown" : counts ? value.valueCents : "otherCurrency",
  );
}

/** What these bottles of one vintage are worth together. */
export function worthOf(
  bottles: readonly WorthBottle[],
  value: KnownValue | null | undefined,
  household: string,
): Worth {
  const worth: Worth = { cents: null, counted: 0, unknown: 0, otherCurrency: 0 };
  if (value && isOwn(value)) worth.own = true;
  for (const each of worthEach(bottles, value, household)) {
    if (typeof each === "number") {
      worth.cents = (worth.cents ?? 0) + each;
      worth.counted += 1;
    } else worth[each] += 1;
  }
  return worth;
}

/** Several vintages together. An item without one (an older server) says nothing: the sum is null then. */
export function addWorth(worths: readonly (Worth | undefined)[]): Worth | null {
  const sum: Worth = { cents: null, counted: 0, unknown: 0, otherCurrency: 0 };
  for (const w of worths) {
    if (!w) return null;
    if (w.cents !== null) sum.cents = (sum.cents ?? 0) + w.cents;
    sum.counted += w.counted;
    sum.unknown += w.unknown;
    sum.otherCurrency += w.otherCurrency;
  }
  return sum;
}
