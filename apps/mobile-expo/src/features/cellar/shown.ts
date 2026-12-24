import { wholeMoney } from "../insights/copy";
import type { Translate } from "../places/copy";
import type { Shown } from "./list";

/**
 * THE LINE ABOVE THE LIST: how much is shown and what it is worth together, with what that amount leaves out. Built
 * here from data so both languages are checked by shown.test.ts.
 */
export interface ShownWords {
  /** "Value of this selection", or of the whole cellar while nothing narrows it. */
  title: string;
  /** The amount in whole units; null when nothing shown has a known value or price. */
  amount: string | null;
  /** "12 bottles · 8 wines". */
  count: string;
  /** What the amount rests on and what it leaves out; empty when every bottle counts at today's value. */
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
  const note = (key: "atPrice" | "unknown" | "otherCurrency", count: number) =>
    count > 0 ? [t(`mobile.cellar.shown.${key}`, { count })] : [];
  return {
    title: t(narrowed ? "mobile.cellar.shown.selection" : "mobile.cellar.shown.cellar"),
    amount,
    count: t("cellar.summary", { bottles: shown.bottles, wines: shown.wines }),
    notes:
      amount && worth
        ? [
            ...note("atPrice", worth.atPrice),
            ...note("unknown", worth.unknown),
            ...note("otherCurrency", worth.otherCurrency),
          ]
        : [],
  };
}

/** One wine's own worth while the list is ordered by it: "€ 360", or that it is not known. */
export function worthWords(
  t: Translate,
  cents: number | null | undefined,
  { currency, locale }: { currency: string | null; locale: string },
): string {
  return cents != null && currency
    ? wholeMoney(cents, currency, locale)
    : t("mobile.cellar.shown.noWorth");
}
