import {
  SOURCES_FRESHNESS,
  wineSourcesView,
  type BottleExtras,
  type VintageDetail,
  type VintageInsightView,
  type WineSourcesData,
  type WineSourcesView,
} from "@cellr/domain";
import { linksOf } from "../../offline/copy-format";

/**
 * THE WORDS AND FACTS OF THE WINE'S PAGE THAT COME FROM SEVERAL ANSWERS, as the web's page puts them together
 * (apps/web/src/features/cellar/vintage-screen.tsx). Plain functions over plain data.
 */

type Words = (key: string, values?: Record<string, string>) => string;

/**
 * Under a bottle: "A gift from … · Kept for … · 25 Dec 2026", or null when nothing is known. `t` is the
 * `bottleExtras` namespace's.
 */
export function extrasLine(
  extras: BottleExtras | undefined,
  t: Words,
  day: (iso: string) => string,
): string | null {
  if (!extras) return null;
  const parts = [
    extras.acquiredHow === "gift"
      ? extras.giftFrom
        ? t("chipGiftFrom", { name: extras.giftFrom })
        : t("chipGift")
      : extras.acquiredHow === "bought"
        ? t("chipBought")
        : null,
    extras.occasionTitle
      ? extras.occasionOn
        ? t("chipOccasionOn", { title: extras.occasionTitle, day: day(extras.occasionOn) })
        : t("chipOccasion", { title: extras.occasionTitle })
      : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** "a, b and c" (English with the comma before "and", Dutch without). The iPhone's Hermes has no Intl.ListFormat. */
export function joinWords(words: readonly string[], locale: string): string {
  if (words.length <= 1) return words[0] ?? "";
  const last = words[words.length - 1]!;
  const first = words.slice(0, -1).join(", ");
  if (locale.startsWith("nl")) return `${first} en ${last}`;
  return `${first}${words.length > 2 ? "," : ""} and ${last}`;
}

/** What the sources ask of a page: a vintage's own (`VintageDetail`), or a wish's card, which has no bottles to list. */
export interface SourcedPage extends Pick<VintageDetail, "vintageId" | "image" | "backImage"> {
  wine: Pick<VintageDetail["wine"], "id" | "type" | "countryCode" | "region" | "appellation">;
  drink: Pick<VintageDetail["drink"], "source" | "from" | "until">;
  bottles: readonly { priceCents: number | null }[];
  opened: readonly unknown[];
  tastings: readonly unknown[];
}
export type SourcedInsight = Pick<VintageInsightView, "insight" | "valuation" | "myValueCents">;

/** Where everything on the page comes from (the domain's `wineSourcesView`), from what the page already has. */
export const sourcesOf = (
  detail: SourcedPage,
  data: WineSourcesData,
  insight: SourcedInsight | null | undefined,
): WineSourcesView =>
  wineSourcesView({
    wine: {
      type: detail.wine.type,
      countryCode: detail.wine.countryCode,
      region: detail.wine.region,
      appellation: detail.wine.appellation,
    },
    data,
    drink: detail.drink,
    insight: insight?.insight
      ? {
          generatedAt: insight.insight.generatedAt,
          researched: insight.insight.output.researched,
          sources: insight.insight.output.sources,
        }
      : null,
    // not the pages a saved copy left out
    valuation: insight?.valuation
      ? { ...insight.valuation, sources: linksOf(insight.valuation.sources) }
      : null,
    ownValue: (insight?.myValueCents ?? null) !== null,
    yours: {
      bottles: detail.bottles.length,
      opened: detail.opened.length,
      tastings: detail.tastings.length,
      prices: detail.bottles.filter((b) => b.priceCents !== null).length,
      photos: (detail.image ? 1 : 0) + (detail.backImage ? 1 : 0),
    },
  });

/** Whether an answer about sources, of `updatedAt`, may still be shown without asking again. */
export const sourcesTrusted = (updatedAt: number | undefined, now: number): boolean =>
  updatedAt !== undefined && now - updatedAt <= SOURCES_FRESHNESS.freshMs;

/** How often the sources are asked again: only while they can be read, and never where the server shows none. */
export const sourcesInterval = (watched: boolean, notShown: boolean): number | false =>
  watched && !notShown ? SOURCES_FRESHNESS.everyMs : false;
