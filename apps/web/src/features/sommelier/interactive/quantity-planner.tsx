"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import {
  GLASSES_EACH_MAX,
  GLASSES_EACH_MIN,
  GUESTS_MAX,
  GUESTS_MIN,
  pourNeedFor,
  stockOutcome,
  type Gathering,
  type PourNeed,
  type StockOutcome,
  type WineStock,
} from "@cellr/domain";
import { parseNumber, Range } from "@/ui/range";
import { stockSizes, stockSizesLine } from "../stock-lines";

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
export interface PlannerValues {
  guests: number;
  /** Null: the app's rule of thumb for the gathering (the glasses control has not been touched). */
  glassesEach: number | null;
  gathering: Gathering;
}

export const plannerValues = (need: PourNeed): PlannerValues => ({
  guests: need.guests,
  glassesEach: need.basis === "stated" ? need.glassesEach : null,
  gathering: need.gathering,
});

/** What the controls reach. People: the domain's own range; the slider shows the first 24 and grows when asked. */
export const PLANNER_PEOPLE_SLIDER_MAX = 24;
export const PLANNER_GLASSES = { min: GLASSES_EACH_MIN, max: GLASSES_EACH_MAX, step: 0.5 } as const;
/** Where the people control starts when the question named no number: a small table, said to be a start. */
export const PLANNER_START_GUESTS = 4;

/** Where the controls start: the need the answer counted with, else a dinner for a few by the rule of thumb. */
export const plannerStart = (asked: PourNeed | null): PlannerValues =>
  asked
    ? plannerValues(asked)
    : { guests: PLANNER_START_GUESTS, glassesEach: null, gathering: "dinner" };

/**
 * What the planner shows for a need: the domain's one verdict choice (`stockOutcome`: short, possibly short, exact or
 * more, with the bottles short and to spare), untouched; and whether nothing at all is free to open, which is said
 * as that ("Geen flessen vrij") instead of short by all that is needed.
 */
export interface PlannerOutcome {
  outcome: StockOutcome;
  /** 75 cl bottles short and to spare, as the domain counts them. */
  short: number;
  spare: number;
  noneFree: boolean;
}

export interface PlannerView extends PlannerOutcome {
  /** The need for the values, as the domain counts it (`pourNeedFor`). */
  need: PourNeed;
}

/** The verdict for a need, as the domain decides it once (`stockOutcome`). Nothing is worked out here. */
export const plannerOutcome = (stock: WineStock, need: PourNeed): PlannerOutcome => ({
  ...stockOutcome(stock, need),
  noneFree: stock.free === 0,
});

/**
 * THE ONE MAPPING from the controls' values to everything the planner shows: the need is `pourNeedFor`'s, the
 * verdict and its numbers `stockOutcome`'s.
 */
export const plannerView = (stock: WineStock, values: PlannerValues): PlannerView => {
  const need = pourNeedFor(values);
  return { need, ...plannerOutcome(stock, need) };
};

/**
 * The verdict in words: "Te weinig: 1 fles", "Precies genoeg", "Genoeg, 2 over"; the cautious "Mogelijk 1 fles te
 * weinig" when the reserved bottle's size is not recorded and the most that may be free would do; "Geen flessen
 * vrij" when nothing is free to open. Every number comes from the domain (`plannerOutcome`).
 */
export function verdictWords(stock: WineStock, need: PourNeed, t: SommelierT): string {
  const { outcome, short, spare, noneFree } = plannerOutcome(stock, need);
  if (noneFree) return t("interactive.planner.noneFree");
  switch (outcome) {
    case "short":
      return t("interactive.planner.verdict.short", { short });
    case "possiblyShort":
      return t("interactive.planner.verdict.possiblyShort", { short });
    case "exact":
      return t("interactive.planner.verdict.exact");
    case "more":
      return t("interactive.planner.verdict.more", { spare });
  }
}

/** What is free to open: "2 vrij om te openen", or that none is. */
export const freeWords = (stock: WineStock, t: SommelierT): string =>
  stock.free === 0
    ? t("interactive.planner.noneFree")
    : t("interactive.planner.free", { free: stock.free });

/**
 * The sizes, and what is free in 75 cl bottles: only when not every bottle is 75 cl (null otherwise). With a
 * reserved bottle whose size is not recorded it is the stock answer's own line (the range, and the cautious number
 * counted with), word for word.
 */
export function formatsWords(stock: WineStock, t: SommelierT): string | null {
  if (!stock.formats.some((f) => f.ml !== 750)) return null;
  if (stock.standardFreeMax !== undefined) return stockSizesLine(stock, t);
  return `${stockSizes(stock.formats, t)} · ${t("interactive.planner.freeStandard", {
    standard: stock.standardFreeExact ?? stock.standardFree,
  })}`;
}

/** "3 flessen van 75 cl nodig (6 glazen per fles)". */
export const needWords = (need: PourNeed, t: SommelierT): string =>
  t("interactive.planner.need", { bottles: need.bottles, perBottle: need.glassesPerBottle });

/** The values differ from where the planner started (the answer's own numbers). */
export const plannerChanged = (start: PlannerValues, values: PlannerValues): boolean =>
  values.guests !== start.guests || values.glassesEach !== start.glassesEach;

/**
 * A number typed in a field, read as the field reads it: null when it is no number (the field keeps its value), else
 * whether it lies outside what the control reaches. Outside, the planner keeps the last number it counted with and
 * says so; it does not move to the nearest end.
 */
export function typedOutside(text: string, min: number, max: number): number | null {
  const typed = parseNumber(text);
  return typed !== null && (typed < min || typed > max) ? typed : null;
}

/** A number typed outside what a control reaches: said once, with the number still counted with. */
interface Notice {
  label: string;
  min: number;
  max: number;
  typed: number;
  held: number;
}

/**
 * ENOUGH FOR THE GUESTS? (blueprint §4.3).
 *
 * The verdict first, in words; then people and glasses each, both as a slider with − and + and a number that can be
 * typed; then what is needed and what is free to open. Every number is the domain's (`plannerView`): moving a
 * control works the need out again in the browser and makes no request. Changed values are said to be changed, with
 * the way back to the answer's own numbers.
 *
 * It is not a live region (the conversation is one already): the verdict sentence goes to `announce`, once per
 * change of sentence.
 */
export function QuantityPlanner({
  stock,
  asked,
  wineName,
  id,
  open,
  announce,
}: QuantityPlannerProps) {
  const t = useTranslations("sommelier");
  const locale = useLocale();
  const start = plannerStart(asked);
  const [values, setValues] = useState<PlannerValues>(start);
  const [notice, setNotice] = useState<Notice | null>(null);
  // A number is only cross-faded once the person has changed something: a kept answer arrives without motion.
  const [moved, setMoved] = useState(false);
  const { need } = plannerView(stock, values);
  const sentence = verdictWords(stock, need, t);
  const changed = plannerChanged(start, values);

  const said = useRef(sentence);
  useEffect(() => {
    if (said.current === sentence) return;
    said.current = sentence;
    announce?.(sentence);
  });

  // A number typed outside the range is caught before the field commits it (capture phase, on the way down): the
  // commit that follows from that same keystroke or blur is refused, so the last number counted with stays.
  const refused = useRef(false);
  const change = (next: PlannerValues) => {
    if (refused.current) return;
    setValues(next);
    setMoved(true);
    setNotice(null);
  };
  const outside =
    (label: string, min: number, max: number, held: number) => (field: EventTarget) => {
      if (!(field instanceof HTMLInputElement) || field.type !== "text") return;
      const typed = typedOutside(field.value, min, max);
      if (typed === null) return;
      setNotice({ label, min, max, typed, held });
      refused.current = true;
      // Until this keystroke or blur has been handled everywhere.
      setTimeout(() => (refused.current = false), 0);
    };
  const peopleLabel = t("interactive.planner.people");
  const glassesLabel = t(
    // By the rule of thumb until the person sets it: said on the control it is about.
    values.glassesEach === null ? "interactive.planner.glassesRule" : "interactive.planner.glasses",
  );
  const peopleOutside = outside(peopleLabel, GUESTS_MIN, GUESTS_MAX, values.guests);
  const glassesOutside = outside(
    t("interactive.planner.glasses"),
    PLANNER_GLASSES.min,
    PLANNER_GLASSES.max,
    need.glassesEach,
  );

  const line = "text-ink-2 tnum";
  const formats = formatsWords(stock, t);
  return (
    <section
      id={id}
      hidden={!open}
      data-testid="interactive-planner"
      aria-label={`${t("interactive.planner.title")} ${wineName}`}
      // Its numbers are not announced one by one: the verdict is said once, through `announce`.
      aria-live="off"
      className="min-w-0"
    >
      {/* Shut, nothing is drawn (and nothing counted is in the page); its values are kept for when it opens. */}
      {open && (
        <>
          <h4 className="text-caption font-medium uppercase tracking-[0.12em] text-bronze">
            {t("interactive.planner.title")}
          </h4>
          <p className="mt-1 font-display text-title leading-snug text-ink tnum">
            <span
              key={sentence}
              data-testid="interactive-verdict"
              className={
                moved
                  ? "inline-block animate-[backdrop-in_180ms_ease-out_both] motion-reduce:animate-none"
                  : undefined
              }
            >
              {sentence}
            </span>
          </p>
          <div className="mt-2 flex min-w-0 flex-col gap-2">
            <div
              onBlurCapture={(e) => peopleOutside(e.target)}
              onKeyDownCapture={(e) => e.key === "Enter" && peopleOutside(e.target)}
            >
              <Range
                label={peopleLabel}
                value={values.guests}
                onChange={(guests) => change({ ...values, guests })}
                min={GUESTS_MIN}
                max={PLANNER_PEOPLE_SLIDER_MAX}
                inputMax={GUESTS_MAX}
                step={1}
                decreaseLabel={t("interactive.planner.fewer")}
                increaseLabel={t("interactive.planner.more")}
                valueText={(guests) => t("interactive.planner.peopleValue", { guests })}
                locale={locale}
              />
            </div>
            <div
              onBlurCapture={(e) => glassesOutside(e.target)}
              onKeyDownCapture={(e) => e.key === "Enter" && glassesOutside(e.target)}
            >
              <Range
                label={glassesLabel}
                value={need.glassesEach}
                onChange={(glassesEach) => change({ ...values, glassesEach })}
                min={PLANNER_GLASSES.min}
                max={PLANNER_GLASSES.max}
                step={PLANNER_GLASSES.step}
                decreaseLabel={t("interactive.planner.fewer")}
                increaseLabel={t("interactive.planner.more")}
                valueText={(glasses) => t("interactive.planner.glassesValue", { glasses })}
                locale={locale}
              />
            </div>
          </div>
          {notice && (
            <p className="mt-1 text-ink tnum" data-testid="interactive-planner-notice">
              {t("interactive.planner.outOfRange", { ...notice })}
            </p>
          )}
          <p className={`mt-2 ${line}`} data-testid="interactive-need">
            {needWords(need, t)}
          </p>
          {stock.free > 0 && (
            <p className={line} data-testid="interactive-free">
              {freeWords(stock, t)}
            </p>
          )}
          {formats && (
            <p className={line} data-testid="interactive-formats">
              {formats}
            </p>
          )}
          {asked === null && !changed && (
            <p className={line} data-testid="interactive-planner-start">
              {t("interactive.planner.start", { guests: start.guests })}
            </p>
          )}
          {changed && (
            <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 text-ink-2 tnum">
              <span data-testid="interactive-planner-changed">
                {asked
                  ? t("interactive.planner.changed", { guests: start.guests })
                  : t("interactive.planner.changedStart")}
              </span>
              <button
                type="button"
                data-testid="interactive-planner-reset"
                className="inline-flex min-h-11 min-w-11 items-center text-accent-fg underline underline-offset-4"
                onClick={() => {
                  setValues(start);
                  setMoved(true);
                  setNotice(null);
                }}
              >
                {t("interactive.planner.reset")}
              </button>
            </p>
          )}
        </>
      )}
    </section>
  );
}
