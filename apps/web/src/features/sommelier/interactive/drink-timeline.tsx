"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  drinkTimeline,
  timelineFraction,
  windowPosition,
  type DrinkTimeline as TimelineSpan,
  type InteractiveWine,
} from "@cellr/domain";
import { MinusIcon, PlusIcon } from "@/ui/icons";

/** The sommelier namespace's translator. */
type SommelierT = ReturnType<typeof useTranslations<"sommelier">>;

export interface DrinkTimelineProps {
  /** The wine's drinking window as the app shows it (`drinkAnnotation`): its years, its phase and its basis. */
  drink: InteractiveWine["drink"];
  /** The reader's current year: the "now" tick, and the year the sentence starts on. */
  thisYear: number;
  /** The wine's name, for the name of the year control. */
  wineName: string;
  /** The question asked how long it keeps: the timeline comes first and starts open. */
  emphasis?: boolean | undefined;
}

/**
 * The window in words, always with what it rests on: "Geschat ±2026–2034 · AI-schatting uit het profiel". Only the
 * household's own window is stated without "estimated". With one year, that year alone; with none, that nothing is
 * known (no years are made up, and none are shown for a phase the app calls unknown).
 */
export function windowWords(drink: DrinkTimelineProps["drink"], t: SommelierT): string {
  const { from, until, basis } = drink;
  if (drink.phase === "unknown" || (from === null && until === null))
    return t("interactive.window.unknown");
  const years =
    from !== null && until !== null
      ? t(basis === "own" ? "interactive.window.own" : "interactive.window.estimated", {
          from,
          until,
        })
      : from !== null
        ? t(basis === "own" ? "interactive.window.ownFrom" : "interactive.window.estimatedFrom", {
            from,
          })
        : t(basis === "own" ? "interactive.window.ownUntil" : "interactive.window.estimatedUntil", {
            until: until!,
          });
  return `${years} · ${t(`interactive.window.basis.${basis}`)}`;
}

/** "2031: binnen het indicatieve venster", from the two years only; null when it cannot be said. */
export function positionWords(
  year: number,
  drink: DrinkTimelineProps["drink"],
  t: SommelierT,
): string | null {
  if (drink.phase === "unknown") return null;
  const position = windowPosition(year, drink);
  return position ? t(`interactive.window.position.${position}`, { year: String(year) }) : null;
}

/** The width of the year control's handle (px): the bar is drawn half of it in from each side. */
const HANDLE = 28;

/**
 * Where a share of the bar (the domain's `timelineFraction`) is on the screen. The bar is drawn half a handle in
 * from each side: exactly the path the centre of a native slider's handle travels, so the handle stands on the year
 * it says. `keep` holds a label that far from the edges, so a year near an end is never cut off.
 */
export function barPlace(fraction: number, keep = 0): string {
  const x = `calc(${HANDLE / 2}px + (100% - ${HANDLE}px) * ${fraction.toFixed(4)})`;
  return keep > 0 ? `clamp(${keep}px, ${x}, calc(100% - ${keep}px))` : x;
}

/** Two year labels closer than this share of the bar would run into each other: they are written as one. */
const LABELS_APART = 0.2;

/** A year held to the years the bar spans. */
const onBar = (year: number, bar: TimelineSpan) => Math.min(bar.end, Math.max(bar.start, year));

const roundButton =
  "grid size-11 shrink-0 place-items-center rounded-full bg-surface text-ink ring-1 ring-hairline transition-colors duration-150 ease-cellr hover:bg-hairline disabled:opacity-35";

/**
 * The bar itself: a neutral track that fades out at both ends (the years go on), the window as one stretch in a
 * single hue, a labelled tick at the reader's year, and over it all a native slider whose handle is the year being
 * looked at. What a year means is carried by where it stands and by the words, never by a colour.
 */
function Bar({
  bar,
  thisYear,
  year,
  name,
  valueText,
  onYear,
  t,
}: {
  bar: TimelineSpan;
  thisYear: number;
  year: number;
  name: string;
  valueText: string | undefined;
  onYear: (year: number) => void;
  t: SommelierT;
}) {
  const from = timelineFraction(bar.from, bar) ?? 0;
  const until = timelineFraction(bar.until, bar) ?? 1;
  const now = timelineFraction(thisYear, bar);
  const oneLabel = until - from < LABELS_APART;
  return (
    <div className="min-w-0 select-none">
      {/* The reader's year, named above the bar; the window's own years are below it, so they never collide. */}
      {/* Room below it for the slider's focus ring, which must not run through the label. */}
      <div className="relative mb-1.5 h-4" aria-hidden="true">
        {now !== null && (
          <span
            data-testid="interactive-window-now-label"
            className="absolute top-0 -translate-x-1/2 text-caption font-medium leading-4 text-ink"
            style={{ left: barPlace(now, 10) }}
          >
            {t("interactive.window.now")}
          </span>
        )}
      </div>
      <div className="relative h-11">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-ink/25 forced-colors:bg-[GrayText] [mask-image:linear-gradient(to_right,transparent,black_14%,black_86%,transparent)]"
        />
        <div
          aria-hidden="true"
          data-testid="interactive-window-stretch"
          className="absolute top-1/2 h-2 min-w-1 -translate-y-1/2 rounded-full bg-bronze forced-colors:bg-[Highlight]"
          style={{ left: barPlace(from), right: `calc(100% - ${barPlace(until)})` }}
        />
        {/* Taller than the handle (40 px against 28): with the handle on this year, 6 px of it still show above and
            below, so "now" is never hidden under the year being looked at. */}
        {now !== null && (
          <div
            aria-hidden="true"
            data-testid="interactive-window-now"
            // Windows High Contrast forces backgrounds to the canvas: the mark keeps a system colour (issue 224).
            className="absolute top-1/2 h-10 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink forced-colors:bg-[CanvasText]"
            style={{ left: barPlace(now) }}
          />
        )}
        <input
          type="range"
          data-testid="interactive-window-range"
          aria-label={name}
          aria-valuetext={valueText}
          min={bar.start}
          max={bar.end}
          step={1}
          value={onBar(year, bar)}
          onChange={(e) => onYear(Number(e.target.value))}
          className={[
            "absolute inset-0 m-0 h-11 w-full cursor-pointer appearance-none rounded-full bg-transparent",
            "[&::-webkit-slider-runnable-track]:h-11 [&::-webkit-slider-runnable-track]:bg-transparent",
            "[&::-webkit-slider-thumb]:mt-2 [&::-webkit-slider-thumb]:size-7 [&::-webkit-slider-thumb]:appearance-none",
            "[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-solid",
            "[&::-webkit-slider-thumb]:border-ink [&::-webkit-slider-thumb]:bg-surface [&::-webkit-slider-thumb]:shadow-sm",
            "[&::-moz-range-track]:h-11 [&::-moz-range-track]:bg-transparent",
            "[&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2",
            "[&::-moz-range-thumb]:border-solid [&::-moz-range-thumb]:border-ink [&::-moz-range-thumb]:bg-surface",
          ].join(" ")}
        />
      </div>
      <div className="relative h-4 text-caption leading-4 text-ink-2 tnum" aria-hidden="true">
        {oneLabel ? (
          <span
            className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
            style={{ left: barPlace((from + until) / 2, 34) }}
          >
            {bar.from === bar.until ? bar.from : `${bar.from}–${bar.until}`}
          </span>
        ) : (
          <>
            <span className="absolute top-0 -translate-x-1/2" style={{ left: barPlace(from, 16) }}>
              {bar.from}
            </span>
            <span className="absolute top-0 -translate-x-1/2" style={{ left: barPlace(until, 16) }}>
              {bar.until}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * WHEN TO DRINK IT (blueprint §4.2).
 *
 * A thin bar in one hue over the span the domain gives (`drinkTimeline`: the window with room on both sides), the
 * window as a stretch, a tick at the reader's year, and the window in words with what it rests on. A year can be
 * looked at by dragging or tapping the bar, with the arrow keys (it is a native slider) and with the − and +
 * buttons; the sentence then says only whether that year lies before, within or after the indicative window
 * (`windowPosition`). No score, peak, curve or forecast: the data has none.
 *
 * With one year known, or none, there is no bar: only the words. Choosing a year is local: no request is made.
 */
export function DrinkTimeline({ drink, thisYear, wineName, emphasis = false }: DrinkTimelineProps) {
  const t = useTranslations("sommelier");
  const bar = drink.phase === "unknown" ? null : drinkTimeline(drink, [thisYear]);
  // The year being looked at; null is the reader's own year.
  const [chosen, setChosen] = useState<number | null>(null);
  // The year the slider stands on, and the one the words name: the same, also when the reader's own year lies too
  // far from the window to be on the bar (then the bar's nearest end).
  const held = bar ? onBar(chosen ?? thisYear, bar) : thisYear;
  const position = positionWords(held, drink, t);
  const valueText =
    position && held === thisYear
      ? t("interactive.window.valueNow", { sentence: position })
      : position;
  return (
    <section
      data-testid="interactive-window"
      data-bar={bar ? "true" : "false"}
      data-emphasis={emphasis ? "true" : "false"}
      aria-label={t("interactive.window.title")}
      // The conversation is a live region already; the slider says its own value (`aria-valuetext`).
      aria-live="off"
      className="min-w-0"
    >
      <h4 className="text-caption font-medium uppercase tracking-[0.12em] text-bronze">
        {t("interactive.window.title")}
      </h4>
      {bar && (
        <div className="mt-1">
          <Bar
            bar={bar}
            thisYear={thisYear}
            year={held}
            name={`${t("interactive.window.year")}: ${wineName}`}
            valueText={valueText ?? undefined}
            onYear={setChosen}
            t={t}
          />
        </div>
      )}
      <p className="mt-1 text-ink-2 tnum" data-testid="interactive-window-words">
        {windowWords(drink, t)}
      </p>
      {position && (
        <p className="font-medium text-ink tnum" data-testid="interactive-window-position">
          {position}
        </p>
      )}
      {bar && (
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="interactive-window-earlier"
            className={roundButton}
            aria-label={`${t("interactive.window.year")}: ${t("interactive.window.earlier")}`}
            disabled={held <= bar.start}
            onClick={() => setChosen(Math.max(bar.start, held - 1))}
          >
            <MinusIcon />
          </button>
          <button
            type="button"
            data-testid="interactive-window-later"
            className={roundButton}
            aria-label={`${t("interactive.window.year")}: ${t("interactive.window.later")}`}
            disabled={held >= bar.end}
            onClick={() => setChosen(Math.min(bar.end, held + 1))}
          >
            <PlusIcon />
          </button>
          <button
            type="button"
            data-testid="interactive-window-to-now"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-surface px-4 text-small font-medium text-ink ring-1 ring-hairline transition-colors duration-150 ease-cellr hover:bg-hairline disabled:opacity-35"
            disabled={held === onBar(thisYear, bar)}
            onClick={() => setChosen(null)}
          >
            {t("interactive.window.toNow")}
          </button>
        </div>
      )}
    </section>
  );
}
