"use client";

import { useTranslations } from "next-intl";
import { drinkTimeline, windowPosition, type InteractiveWine } from "@cellr/domain";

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
        ? t("interactive.window.estimatedFrom", { from })
        : t("interactive.window.estimatedUntil", { until: until! });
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

/**
 * WHEN TO DRINK IT (blueprint §4.2).
 *
 * PR A draws it plainly and completely: the window in words with its basis, and where the reader's year lies against
 * it. Whether there is a bar at all is the domain's rule (`drinkTimeline`: both years, or none), marked here so the
 * drawing and its tests agree. PR C draws the bar, the "now" tick and the year control; this props type is final.
 */
export function DrinkTimeline({ drink, thisYear, emphasis = false }: DrinkTimelineProps) {
  const t = useTranslations("sommelier");
  const bar = drink.phase === "unknown" ? null : drinkTimeline(drink, [thisYear]);
  const position = positionWords(thisYear, drink, t);
  return (
    <section
      data-testid="interactive-window"
      data-bar={bar ? "true" : "false"}
      data-emphasis={emphasis ? "true" : "false"}
      aria-label={t("interactive.window.title")}
      className="min-w-0"
    >
      <h4 className="text-caption font-medium uppercase tracking-[0.12em] text-bronze">
        {t("interactive.window.title")}
      </h4>
      <p className="mt-1 text-ink-2 tnum" data-testid="interactive-window-words">
        {windowWords(drink, t)}
      </p>
      {position && (
        <p className="text-ink tnum" data-testid="interactive-window-position">
          {position}
        </p>
      )}
    </section>
  );
}
