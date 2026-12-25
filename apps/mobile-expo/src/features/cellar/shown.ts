import type { Worth } from "@cellr/domain";
import { leftOutWords, wholeMoney } from "../insights/copy";
import type { Translate } from "../places/copy";
import type { Shown } from "./list";

/**
 * THE LINE ABOVE THE LIST: how much is shown and what it is worth together, with what that amount leaves out. Built
 * here from data so both languages are checked by shown.test.ts.
 */
export interface ShownWords {
  /** "Value of this selection", or of the whole cellar while nothing narrows it. */
  title: string;
  /** The amount in whole units; null when nothing shown has a known value. */
  amount: string | null;
  /** "12 bottles · 8 wines". */
  count: string;
  /** The bottles the amount leaves out, in Insights' words; empty when every bottle counts. */
  notes: string[];
}

export function shownWords(
  t: Translate,
  shown: Shown,
  { narrowed, currency, locale }: { narrowed: boolean; currency: string | null; locale: string },
): ShownWords {
  const { worth } = shown;
  const amount =
    worth && worth.cents !== null && currency ? wholeMoney(worth.cents, currency, locale) : null;
  return {
    title: t(narrowed ? "mobile.cellar.shown.selection" : "mobile.cellar.shown.cellar"),
    amount,
    count: t("cellar.summary", { bottles: shown.bottles, wines: shown.wines }),
    notes: amount ? leftOutWords(t, worth) : [],
  };
}

/** One wine's own worth while the list is ordered by it: "€ 360", that it is in another currency, or not known. */
export function worthWords(
  t: Translate,
  worth: Worth | undefined,
  { currency, locale }: { currency: string | null; locale: string },
): string {
  if (worth && worth.cents !== null && currency) return wholeMoney(worth.cents, currency, locale);
  return t(worth && worth.otherCurrency > 0 ? "cellar.worthElsewhere" : "cellar.noWorth");
}
