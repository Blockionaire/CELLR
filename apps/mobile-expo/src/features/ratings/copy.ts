import {
  formatVintage,
  type JournalEntry,
  type RatingInsights,
  type TastingView,
} from "@cellr/domain";
import type { Translate } from "../places/copy";
import { starsNumber, scoreNumber } from "../../i18n/stars";

/** MY RATINGS' WORDS that are built from data, checked in both languages by copy.test.ts. */

/** "Domaine Fictif Cuvée Exemple 2019". */
export const wineTitle = (e: Pick<JournalEntry, "producer" | "wineName" | "year">): string =>
  `${e.producer} ${e.wineName} ${formatVintage(e.year)}`.trim();

/** "3.5 out of 5 stars", or "No stars". */
export const starsSpoken = (t: Translate, score: number | null): string =>
  score === null ? t("ratings.unrated") : t("tasting.rated", { stars: scoreNumber(t, score) });

/** A mean always says how many wines are behind it: "4.4 ★ · 3 wines". */
export const meanText = (t: Translate, average: number, wines: number): string =>
  `${starsNumber(t, average)} ★ · ${t("ratings.insights.wines", { count: wines })}`;
export const meanSpoken = (t: Translate, average: number, wines: number): string =>
  `${t("tasting.rated", { stars: starsNumber(t, average) })}, ${t("ratings.insights.wines", { count: wines })}`;

/** "You drink most from …, but rate … highest: …"; null when there is no such contrast. */
export function contrastText(t: Translate, { oftenVsBest: c }: RatingInsights): string | null {
  if (!c) return null;
  return t("ratings.insights.contrast", {
    often: c.often.key,
    oftenWines: c.often.wines,
    best: c.best.key,
    bestWines: c.best.wines,
    average: starsNumber(t, c.best.average),
  });
}

/** "A discovery: you rate … yet it is only …% of what you taste."; null without one. */
export function discoveryText(t: Translate, { discovery: d }: RatingInsights): string | null {
  if (!d) return null;
  return t("ratings.insights.discovery", {
    name: d.kind === "style" ? t(`wineTypes.${d.favourite.key}`) : d.favourite.key,
    wines: d.favourite.wines,
    average: starsNumber(t, d.favourite.average),
    share: Math.round(d.share * 100),
  });
}

/** The entry as the rating sheet takes a tasting (features/cellar/tasting-sheet.tsx): its own stars, words and note. */
export const tastingOf = (e: JournalEntry, userId: string): TastingView => ({
  id: e.tastingId,
  vintageId: e.vintageId,
  bottleId: e.bottleId,
  userId,
  userName: null,
  score: e.score,
  descriptors: e.descriptors,
  note: e.note,
  tastedAt: e.tastedAt,
  mine: true,
});
