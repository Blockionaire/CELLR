"use client";

import { useTranslations } from "next-intl";
import {
  mayStillSuffice,
  pourNeedFor,
  stockVerdict,
  type PourNeed,
  type WineStock,
} from "@cellr/domain";

/** The sommelier namespace's translator. */
type SommelierT = ReturnType<typeof useTranslations<"sommelier">>;

export interface QuantityPlannerProps {
  /** The wine's counted stock (`answer.interactive.wines[n].stock`): what every verdict is counted against. */
  stock: WineStock;
  /**
   * The need the answer itself counted with (a stock answer whose question stated a number of people): where the
   * controls start, and what "reset" goes back to. Null: the question stated none.
   */
  asked: PourNeed | null;
  /** The wine's name, for the names of the controls. */
  wineName: string;
  /** The panel's id, so the "do I have enough?" action can point at it (`aria-controls`). */
  id?: string | undefined;
  /** Whether it is open: the answer decides (the newest turn whose question stated people; the action). */
  open: boolean;
  onOpenChange?: ((open: boolean) => void) | undefined;
  /**
   * Says the verdict sentence to assistive technology, once per change (the caller debounces it and owns the one
   * status region; the planner itself is `aria-live="off"`).
   */
  announce?: ((sentence: string) => void) | undefined;
}

/** The three numbers a need is made of, as the planner holds them: glasses are the person's own, or the rule. */
export const plannerValues = (need: PourNeed) => ({
  guests: need.guests,
  glassesEach: need.basis === "stated" ? need.glassesEach : null,
  gathering: need.gathering,
});

/**
 * The verdict in words: "Te weinig: 1 fles", "Precies genoeg", "Genoeg, 2 over"; or the cautious "Mogelijk 1 fles te
 * weinig" when the reserved bottle's size is not recorded and the most that may be free would do. Every number
 * comes from the domain (`stockVerdict`, `mayStillSuffice`).
 */
export function verdictWords(stock: WineStock, need: PourNeed, t: SommelierT): string {
  const verdict = stockVerdict(stock, need);
  if (verdict.verdict === "short")
    return t(
      mayStillSuffice(stock, need)
        ? "interactive.planner.verdict.maybeShort"
        : "interactive.planner.verdict.short",
      { short: verdict.short },
    );
  return verdict.verdict === "exact"
    ? t("interactive.planner.verdict.exact")
    : t("interactive.planner.verdict.more", { spare: verdict.spare });
}

/** What is free to open, and in 75 cl bottles only when the sizes differ (a range when a reserved size is unknown). */
export function freeWords(stock: WineStock, t: SommelierT): string {
  if (stock.free === 0) return t("interactive.planner.noneFree");
  const free = t("interactive.planner.free", { free: stock.free });
  if (!stock.formats.some((f) => f.ml !== 750)) return free;
  const least = stock.standardFreeExact ?? stock.standardFree;
  return `${free} · ${
    stock.standardFreeMax !== undefined
      ? t("interactive.planner.freeRange", { least, most: stock.standardFreeMax })
      : t("interactive.planner.freeStandard", { standard: least })
  }`;
}

/** "Voor 6 personen, 3 per persoon: 3 flessen van 75 cl nodig"; the rule of thumb is said to be one. */
export const needWords = (need: PourNeed, t: SommelierT): string =>
  t(need.basis === "rule" ? "interactive.planner.needRule" : "interactive.planner.need", {
    guests: need.guests,
    glasses: need.glassesEach,
    bottles: need.bottles,
  });

/**
 * ENOUGH FOR THE GUESTS? (blueprint §4.3).
 *
 * PR A draws it plainly and completely, for the numbers the answer was asked with: the verdict first, then the need
 * and what is free to open. The need is worked out again here from its three numbers through the domain's own
 * functions (`pourNeedFor`, `stockVerdict`), the path the sliders will take, so the plain drawing already proves it
 * gives the answer's numbers. PR C adds the controls (people, glasses each, reset); this props type is final.
 */
export function QuantityPlanner({ stock, asked, id, open }: QuantityPlannerProps) {
  const t = useTranslations("sommelier");
  const need = asked ? pourNeedFor(plannerValues(asked)) : null;
  return (
    <section
      id={id}
      hidden={!open}
      data-testid="interactive-planner"
      aria-label={t("interactive.planner.title")}
      // Its numbers are not announced one by one: the verdict is said once, through `announce`.
      aria-live="off"
      className="min-w-0"
    >
      <h4 className="text-caption font-medium uppercase tracking-[0.12em] text-bronze">
        {t("interactive.planner.title")}
      </h4>
      {need && (
        <p className="mt-1 font-medium text-ink tnum" data-testid="interactive-verdict">
          {verdictWords(stock, need, t)}
        </p>
      )}
      {need && (
        <p className="text-ink-2 tnum" data-testid="interactive-need">
          {needWords(need, t)}
        </p>
      )}
      <p
        className={need ? "text-ink-2 tnum" : "mt-1 text-ink-2 tnum"}
        data-testid="interactive-free"
      >
        {freeWords(stock, t)}
      </p>
    </section>
  );
}
