"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import {
  GLASSES_EACH_MAX,
  GLASSES_EACH_MIN,
  GUESTS_MAX,
  GUESTS_MIN,
  pourNeedFor,
  stockOutcome,
  type Gathering,
  type PourNeed,
  type WineStock,
} from "@cellr/domain";
import { parseNumber, Range } from "@/ui/range";
import { stockSizes } from "../stock-lines";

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
  /**
   * Whether the question named a number of people the planner does not start from (out of range, a menu's count):
   * then its start is said plainly, never "no number named". Default false.
   */
  named?: boolean | undefined;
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

/**
 * What the controls reach. People: the domain's own range; the slider shows the first 24 and grows with a larger
 * number (`plannerReach`).
 */
export const PLANNER_PEOPLE_SLIDER_MAX = 24;
export const PLANNER_GLASSES = { min: GLASSES_EACH_MIN, max: GLASSES_EACH_MAX, step: 0.5 } as const;
/** Where the people control starts when the question named no number: a small table, said to be a start. */
export const PLANNER_START_GUESTS = 4;

/** Where the controls start: the need the answer counted with, else a dinner for a few by the rule of thumb. */
export const plannerStart = (asked: PourNeed | null): PlannerValues =>
  asked
    ? plannerValues(asked)
    : { guests: PLANNER_START_GUESTS, glassesEach: null, gathering: "dinner" };

/** How far the people slider reaches: its own top, grown to the largest number of people counted with since. */
export const plannerReach = (reach: number, guests: number): number => Math.max(reach, guests);

/** Where the people slider's top starts: its own, or the number the answer was asked with when that is larger. */
export const plannerReachStart = (start: PlannerValues): number =>
  plannerReach(PLANNER_PEOPLE_SLIDER_MAX, start.guests);

export interface PlannerView extends ReturnType<typeof stockOutcome> {
  /** The need for the values, as the domain counts it (`pourNeedFor`). */
  need: PourNeed;
}

/**
 * THE ONE MAPPING from the controls' values to everything the planner shows: the need is `pourNeedFor`'s, the
 * verdict and its numbers (short, possibly short, exact or more; bottles short and to spare) are the domain's one
 * verdict choice, `stockOutcome`, untouched.
 */
export const plannerView = (stock: WineStock, values: PlannerValues): PlannerView => {
  const need = pourNeedFor(values);
  return { need, ...stockOutcome(stock, need) };
};

/**
 * The verdict in words, in the stock answer's own wording (PR #181: "1 fles te weinig: …", "Precies genoeg: …",
 * "Ruim genoeg: … (2 over)"), so one verdict reads the same on the screen: "1 fles te weinig", "Mogelijk 1 fles te
 * weinig", "Precies genoeg", "Ruim genoeg: 2 over". Every number comes from the domain (`stockOutcome`).
 */
export function verdictWords(stock: WineStock, need: PourNeed, t: SommelierT): string {
  const { outcome, short, spare } = stockOutcome(stock, need);
  return t(`interactive.planner.verdict.${outcome}`, { short, spare });
}

const mixedSizes = (stock: WineStock) => stock.formats.some((f) => f.ml !== 750);

/**
 * What is free to open, in the unit the need is counted in, for the line beside the need: "6 flessen vrij om te
 * openen"; with other sizes than 75 cl, what they come to ("Omgerekend 4 × 75 cl vrij om te openen"), or the range
 * when a reserved bottle's size is not recorded, with the cautious number counted with; or that none is free.
 */
export function freeWords(stock: WineStock, t: SommelierT): string {
  if (stock.free === 0) return t("interactive.planner.noneFree");
  if (!mixedSizes(stock)) return t("interactive.planner.free", { free: stock.free });
  const least = stock.standardFreeExact ?? stock.standardFree;
  return stock.standardFreeMax !== undefined
    ? t("interactive.planner.freeStandardRange", { least, most: stock.standardFreeMax })
    : t("interactive.planner.freeStandard", { standard: least });
}

/**
 * The bottles themselves, only when not every bottle is 75 cl (null otherwise): "3 flessen: 1 magnum (150 cl),
 * 2 × 75 cl; 3 vrij om te openen.", with what is reserved, and that its size is not recorded when it is not.
 */
export function formatsWords(stock: WineStock, t: SommelierT): string | null {
  if (!mixedSizes(stock)) return null;
  const reserved =
    stock.reserved === 0
      ? ""
      : stock.standardFreeMax !== undefined
        ? t("interactive.planner.reservedUnknown", { reserved: stock.reserved })
        : stock.reservedFormats
          ? t("interactive.planner.reservedSizes", { sizes: stockSizes(stock.reservedFormats, t) })
          : "";
  return (
    t("interactive.planner.formats", {
      bottles: stock.bottles,
      sizes: stockSizes(stock.formats, t),
      free: stock.free,
    }) + reserved
  );
}

/** "3 flessen van 75 cl nodig (6 glazen per fles)". */
export const needWords = (need: PourNeed, t: SommelierT): string =>
  t("interactive.planner.need", { bottles: need.bottles, perBottle: need.glassesPerBottle });

/**
 * The people or the glasses counted with differ from the answer's own (glasses set back to the rule's number are not
 * a change).
 */
export function plannerChanged(start: PlannerValues, values: PlannerValues): boolean {
  const [asked, now] = [pourNeedFor(start), pourNeedFor(values)];
  return asked.guests !== now.guests || asked.glassesEach !== now.glassesEach;
}

/** Why a typed number is refused: outside what the control reaches, or not one of its steps. */
export type RefusalKind = "range" | "whole" | "step";

/**
 * A number typed in a field, read as the field reads it (`parseNumber`, the locale's thousands included): null when
 * it is no number (the field keeps its value) or one the control takes; else why it is refused. A refused number is
 * not moved to the nearest end or step: the planner keeps the last number it counted with, and says so.
 */
export function refusal(
  text: string,
  control: { min: number; max: number; step: number },
  locale?: string,
): { kind: RefusalKind; typed: number } | null {
  const typed = parseNumber(text, locale);
  if (typed === null) return null;
  if (typed < control.min || typed > control.max) return { kind: "range", typed };
  const steps = (typed - control.min) / control.step;
  if (Math.abs(steps - Math.round(steps)) > 1e-9)
    return { kind: control.step === 1 ? "whole" : "step", typed };
  return null;
}

/** A refused number, as said under the controls. */
interface Notice {
  control: "people" | "glasses";
  words: string;
}

const PEOPLE = { min: GUESTS_MIN, max: GUESTS_MAX, step: 1 } as const;

/**
 * ENOUGH FOR THE GUESTS? (blueprint §4.3).
 *
 * The verdict first, in words; then people and glasses each, both as a slider with − and + and a number that can be
 * typed; then what is needed and, beside it in the same unit, what is free to open. Every number is the domain's
 * (`plannerView`): moving a control works the need out again in the browser and makes no request. Changed values are
 * said to be changed, with the way back to the answer's own numbers.
 *
 * It is not a live region (the conversation is one already): the verdict sentence goes to `announce`, once per
 * change of sentence, and so does a refused number's message (which also describes its field).
 */
export function QuantityPlanner({
  stock,
  asked,
  named = false,
  wineName,
  id,
  open,
  announce,
}: QuantityPlannerProps) {
  const t = useTranslations("sommelier");
  const locale = useLocale();
  const noticeId = `${useId()}-notice`;
  const start = plannerStart(asked);
  const [values, setValues] = useState<PlannerValues>(start);
  const [reach, setReach] = useState(() => plannerReachStart(start));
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

  // A refused number is caught before the field commits it (capture phase, on the way down): the commit that follows
  // from that same keystroke or blur is ignored, so the last number counted with stays.
  const refused = useRef(false);
  const change = (next: PlannerValues) => {
    if (refused.current) return;
    setValues(next);
    setReach((r) => plannerReach(r, next.guests));
    setMoved(true);
    setNotice(null);
  };
  const glassesLabel = t("interactive.planner.glasses");
  const refuse =
    (
      which: Notice["control"],
      label: string,
      range: typeof PEOPLE | typeof PLANNER_GLASSES,
      held: number,
    ) =>
    (field: EventTarget) => {
      if (!(field instanceof HTMLInputElement) || field.type !== "text") return;
      const no = refusal(field.value, range, locale);
      if (no === null) return;
      const words =
        no.kind === "range"
          ? t("interactive.planner.outOfRange", { label, ...range, typed: no.typed, held })
          : t(`interactive.planner.${no.kind === "whole" ? "notWhole" : "offStep"}`, {
              label,
              step: range.step,
              typed: no.typed,
              held,
            });
      setNotice({ control: which, words });
      announce?.(words);
      refused.current = true;
      // Until this keystroke or blur has been handled everywhere.
      setTimeout(() => (refused.current = false), 0);
    };
  const peopleLabel = t("interactive.planner.people");
  const peopleRefused = refuse("people", peopleLabel, PEOPLE, values.guests);
  const glassesRefused = refuse("glasses", glassesLabel, PLANNER_GLASSES, need.glassesEach);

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
              onBlurCapture={(e) => peopleRefused(e.target)}
              onKeyDownCapture={(e) => e.key === "Enter" && peopleRefused(e.target)}
            >
              <Range
                label={peopleLabel}
                value={values.guests}
                onChange={(guests) => change({ ...values, guests })}
                min={GUESTS_MIN}
                // Grown with a larger number, it stays grown until "reset": the slider does not jump under a finger.
                max={reach}
                inputMax={GUESTS_MAX}
                step={1}
                decreaseLabel={t("interactive.planner.fewer")}
                increaseLabel={t("interactive.planner.more")}
                valueText={(guests) => t("interactive.planner.peopleValue", { guests })}
                locale={locale}
                describedBy={notice?.control === "people" ? noticeId : undefined}
                invalid={notice?.control === "people"}
              />
            </div>
            <div
              onBlurCapture={(e) => glassesRefused(e.target)}
              onKeyDownCapture={(e) => e.key === "Enter" && glassesRefused(e.target)}
            >
              <Range
                // By the rule of thumb until the person sets it: said on the control it is about.
                label={
                  values.glassesEach === null ? t("interactive.planner.glassesRule") : glassesLabel
                }
                value={need.glassesEach}
                onChange={(glassesEach) => change({ ...values, glassesEach })}
                min={PLANNER_GLASSES.min}
                max={PLANNER_GLASSES.max}
                step={PLANNER_GLASSES.step}
                decreaseLabel={t("interactive.planner.fewer")}
                increaseLabel={t("interactive.planner.more")}
                valueText={(glasses) => t("interactive.planner.glassesValue", { glasses })}
                locale={locale}
                describedBy={notice?.control === "glasses" ? noticeId : undefined}
                invalid={notice?.control === "glasses"}
              />
            </div>
          </div>
          {notice && (
            <p
              id={noticeId}
              className="mt-1 text-ink tnum"
              data-testid="interactive-planner-notice"
            >
              {notice.words}
            </p>
          )}
          <p className={`mt-2 ${line}`} data-testid="interactive-need">
            {needWords(need, t)}
          </p>
          <p className={line} data-testid="interactive-free">
            {freeWords(stock, t)}
          </p>
          {formats && (
            <p className={line} data-testid="interactive-formats">
              {formats}
            </p>
          )}
          {asked === null && !changed && (
            <p className={line} data-testid="interactive-planner-start">
              {t(named ? "interactive.planner.startNamed" : "interactive.planner.start", {
                guests: start.guests,
              })}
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
                  setReach(plannerReachStart(start));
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
