import {
  PHASE_TONE,
  formatVintage,
  reminderWhen,
  type CellarItem,
  type DrinkPhase,
  type DrinkSummary,
  type HomeView,
  type OpenedEntry,
  type Reminder,
} from "@cellr/domain";
import type { Palette } from "../../ui/tokens";
import type { Translate } from "../places/copy";
import { daysSince, partOfDay } from "./model";
import { uncountedLine } from "../insights/copy";
import { starsNumber, scoreNumber } from "../../i18n/stars";

/**
 * HOME'S WORDS that are built from data (WP7). The web's own (`home`, `drink`) wherever the web has them, the app's
 * (`mobile.home`) for what only the app says. Plain TypeScript over a translator, so copy.test.ts checks every line
 * in English and Dutch against the real catalogue.
 *
 * Hermes has no `Intl.RelativeTimeFormat`, so "3 days ago" is a message of the app's own (`mobile.home.openedDays`),
 * not the web's `RelativeTimeFormat`; `Intl.DateTimeFormat` and `Intl.NumberFormat` are there.
 */

export type { Translate };

/** "Good evening, Sam", or "Good evening" without a name: by the phone's clock. */
export function greeting(t: Translate, name: string | null, hour: number): string {
  const part = partOfDay(hour);
  return name ? t(`home.greeting${part}`, { name }) : t(`home.greeting${part}Anon`);
}

/** "Tuesday 22 December", by the phone's calendar and the app's language. */
export function todayLine(locale: string, now: Date): string {
  return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(
    now,
  );
}

/** What the bottles cost together, whole units, as on the web ("€ 340"); null when no price is known. */
export function paidMoney(home: HomeView, locale: string): string | null {
  if (home.valueCents === null) return null;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: home.currency ?? "EUR",
      maximumFractionDigits: 0,
    }).format(home.valueCents / 100);
  } catch {
    return null;
  }
}

/**
 * "12 bottles · 5 wines · €340 paid": the cellar in one line, the way into Insights. Prices in another currency
 * are not in that sum, and the line says so (insights/copy.ts `uncountedLine`).
 */
export function figures(t: Translate, home: HomeView, locale: string): string {
  const counts = t("home.summary", { bottles: home.bottleCount, wines: home.wineCount });
  const money = paidMoney(home, locale);
  const line = money ? `${counts} · ${t("mobile.home.paid", { money })}` : counts;
  const uncounted = uncountedLine(t, home.uncounted);
  return uncounted ? `${line} · ${uncounted}` : line;
}

/** "Domaine Fictif · 2019". */
export const wineLine = (wine: Pick<CellarItem, "producer" | "year">): string =>
  `${wine.producer} · ${formatVintage(wine.year)}`;

/** Where a wine is in its window, in words ("At its best"); null when it has none. */
export function phaseWord(t: Translate, drink: DrinkSummary): string | null {
  if (drink.phase === "unknown") return null;
  return t(`drink.phase.${drink.phase}`);
}

/** The domain's tone of a phase (maturity.ts), as a colour of the palette. */
export function phaseColour(phase: DrinkPhase): keyof Palette {
  const tone = PHASE_TONE[phase];
  return tone === "muted" ? "ink3" : tone;
}

/** Why tonight's bottle: "At its best · 2020–2030 · You have 3." (the web's PickWords). */
export function pickWhy(t: Translate, pick: CellarItem): string {
  const parts: string[] = [];
  const phase = phaseWord(t, pick.drink);
  if (phase) parts.push(phase);
  if (pick.drink.from !== null && pick.drink.until !== null && !pick.drink.uncertain)
    parts.push(t("drink.window", { from: pick.drink.from, until: pick.drink.until }));
  parts.push(pick.count === 1 ? t("home.pickLast") : t("home.pickCount", { count: pick.count }));
  return parts.join(" · ");
}

/** "In 3 days", "Tomorrow", "Today", "2 days ago". */
export function reminderText(t: Translate, reminder: Reminder): string {
  return t(`home.reminder.${reminderWhen(reminder.daysUntil)}`, {
    days: Math.abs(reminder.daysUntil),
  });
}

/** "today", "yesterday", "3 days ago"; past two months the day itself ("12 Oct 2026"). */
export function openedWhen(t: Translate, iso: string, now: number, locale: string): string {
  const days = daysSince(iso, now);
  if (days >= 60)
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  return t("mobile.home.openedDays", { days });
}

/** What the row of a bottle opened lately says on its right: the stars given, "Rate it", or nothing. */
export function openedValue(t: Translate, entry: OpenedEntry): string | undefined {
  if (entry.myScore !== null) return t("home.ratedStars", { stars: scoreNumber(t, entry.myScore) });
  return entry.rated ? undefined : t("home.rateIt");
}

/** "3 bottles without a place". */
export const unplacedLine = (t: Translate, count: number): string =>
  t("mobile.home.unplaced", { count });

/** "28 of 40 spots taken". */
export const spaceLine = (t: Translate, space: { used: number; capacity: number }): string =>
  t("mobile.home.space", space);

/** "4 wines rated · average 4.2 ★", or what the journal is for while nothing is rated. */
export const ratingsLine = (
  t: Translate,
  ratings: { wines: number; average: number | null },
): string =>
  ratings.wines > 0
    ? t("home.ratingsSummary", {
        count: ratings.wines,
        average: ratings.average === null ? "—" : starsNumber(t, ratings.average),
      })
    : t("home.ratingsStart");
