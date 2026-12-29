import {
  formatVintage,
  MIN_FAVOURITE_WINES,
  type TasteProfileView,
  type TasteReason,
  type TasteScale,
  type TasteSection,
  type WineRef,
} from "@cellr/domain";
import type { Translate } from "../places/copy";
import { starsNumber, scoreNumber } from "../../i18n/stars";

/** THE TASTE PROFILE'S WORDS that are built from data, checked in both languages by copy.test.ts. */

/** "Medium", "Very full": what a value of 1 to 5 means on a scale. */
export const levelWord = (t: Translate, scale: TasteScale, value: number): string =>
  t(`taste.scales.${scale}.levels.${value}`);

/** What VoiceOver reads for a gauge: the scale, my own setting and the trend. The same words as on the web. */
export function gaugeSpoken(
  t: Translate,
  scale: TasteScale,
  mine: number | null,
  trend: { value: number; wines: number } | null,
): string {
  return [
    t(`taste.scales.${scale}.name`),
    mine !== null
      ? t("taste.gauge.mineSpoken", { value: mine, word: levelWord(t, scale, mine) })
      : t("taste.gauge.mineUnset"),
    trend
      ? t("taste.gauge.trendSpoken", { value: trend.value, count: trend.wines })
      : t("taste.gauge.trendNone"),
  ].join(". ");
}

/** The line under the three figures: how far along the profile is. */
export function heroLine(t: Translate, { overview: o }: TasteProfileView): string {
  const toGo = Math.max(0, MIN_FAVOURITE_WINES - o.winesRated);
  return o.tastings === 0
    ? t("taste.heroEmpty")
    : toGo > 0
      ? t("taste.heroToGo", { count: toGo })
      : t("taste.heroReady", { count: o.tastings });
}

/** "4 wines tasted, 3 rated · average 4.2★". */
export const typeSummary = (t: Translate, s: TasteSection): string =>
  [
    t("taste.typeSummary", { wines: s.winesTasted, rated: s.winesRated }),
    s.average !== null ? t("taste.typeAverage", { stars: starsNumber(t, s.average) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** "3 wines · average 4.2★", for a kind of wine tasted. */
export const tastedLine = (t: Translate, wines: number, average: number | null): string =>
  [
    t("taste.wines", { count: wines }),
    average !== null ? t("taste.typeAverage", { stars: starsNumber(t, average) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** "Rioja: 4.6★ from you, over 5 wines": why a wine suits my taste. */
export const reasonLine = (t: Translate, { key, average, wines }: TasteReason): string =>
  t("mobile.mine.taste.reason", { name: key, stars: starsNumber(t, average), count: wines });

/** "Rioja: you rated 2 wines highly. One more and it is a favourite." */
export const nearlyLine = (
  t: Translate,
  { key, wines }: NonNullable<TasteSection["nearly"]>[number],
): string => t("mobile.mine.taste.nearlyLine", { name: key, count: wines });

export const exampleTitle = (e: Pick<WineRef, "producer" | "wineName" | "year">): string =>
  `${e.producer} ${e.wineName} ${formatVintage(e.year)}`;
export const exampleStars = (t: Translate, e: WineRef): string => `${scoreNumber(t, e.score)}★`;
