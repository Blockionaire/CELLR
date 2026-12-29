import {
  countryName,
  foreignProfile,
  groupWishes,
  searchWishes,
  sortWishes,
  wishedWines,
  type WishCardView,
  type WishedWine,
  type WishGroup,
  type WishGrouping,
  type WishlistItem,
  type WishlistView,
  type WishSort,
} from "@cellr/domain";
import type { SourcedInsight, SourcedPage } from "../cellar/origins";
import { wholeMoney } from "../insights/copy";
import type { Translate } from "../places/copy";

/**
 * WHAT THE WISHLIST AND A WISH'S CARD SHOW, worked out from the answers apart from React Native, so that it runs under
 * Node. The rules for searching, sorting and grouping are the domain's (packages/domain/src/wish-list.ts).
 */

// ---- The list ---------------------------------------------------------------------------------------

export interface WishChoice {
  query: string;
  sort: WishSort;
  group: WishGrouping;
}
export const WISH_START: WishChoice = { query: "", sort: "recent", group: "none" };

/** How many choices differ from how the list opens: the number on the button. What was typed is seen already. */
export const wishChoices = ({ sort, group }: WishChoice): number =>
  (sort === WISH_START.sort ? 0 : 1) + (group === WISH_START.group ? 0 : 1);

/** The groups to show, and how many wines there are in them. */
export function wishGroups(
  { items, currency }: Pick<WishlistView, "items" | "currency">,
  { query, sort, group }: WishChoice,
  locale: string,
): { groups: WishGroup[]; found: number } {
  const country = (code: string | null) => countryName(code, locale);
  const found = searchWishes(wishedWines(items), query, country);
  return {
    groups: groupWishes(sortWishes(found, sort), group, { country, currency }),
    found: found.length,
  };
}

/** A group's title in the person's language; null for the one group of an ungrouped list. */
export function groupTitle(
  t: Translate,
  { of }: WishGroup,
  { locale, currency }: { locale: string; currency: string },
): string | null {
  const money = (cents: number) => wholeMoney(cents, currency, locale);
  switch (of.by) {
    case "none":
      return null;
    case "type":
      return t(`wineTypes.${of.type}`);
    case "country":
      return countryName(of.countryCode, locale) ?? t("mobile.mine.wishlist.unknown.country");
    case "region":
      return of.region ?? t("mobile.mine.wishlist.unknown.region");
    case "price": {
      if (of.band === null) return t("mobile.mine.wishlist.unknown.price");
      const { fromCents, belowCents } = of.band;
      if (belowCents === null)
        return t("mobile.mine.insights.figures.bandFrom", { from: money(fromCents) });
      return fromCents === 0
        ? t("mobile.mine.insights.figures.bandBelow", { below: money(belowCents) })
        : t("mobile.mine.insights.figures.band", {
            from: money(fromCents),
            below: money(belowCents),
          });
    }
    case "cellar":
      return t(of.have ? "mobile.mine.wishlist.have" : "mobile.mine.wishlist.haveNot");
  }
}

/** "Added by …", for a list several people put wines on; null when nobody knows any more. */
export function addedByLine(t: Translate, { addedBy }: WishlistItem): string | null {
  if (!addedBy) return null;
  if (addedBy.mine) return t("mobile.mine.wishlist.addedByYou");
  return addedBy.name
    ? t("mobile.mine.wishlist.addedBy", { name: addedBy.name })
    : t("mobile.mine.wishlist.addedBySomeone");
}

/** The wish a tap on the wine itself opens: the first, "any vintage" when there is one. */
export const firstWish = (wine: WishedWine): WishlistItem => wine.wishes[0]!;

// ---- The full card ----------------------------------------------------------------------------------

/**
 * A wish's card from the list alone, while the rest is on its way or cannot be fetched: the wine and the wish are
 * there at once, and nothing is said that is not known yet.
 */
export function cardFromList(list: WishlistView | undefined, wishId: string): WishCardView | null {
  const wish = list?.items.find((item) => item.id === wishId);
  if (!list || !wish) return null;
  return {
    wish,
    wine: { appellation: null, grapes: [] },
    image: null,
    art: null,
    currency: list.currency,
    vintages: [],
    tastings: [],
    profile: null,
  };
}

/** The year the profile is about, when that needs saying: it is not the one vintage that is wished for. */
export const profileYear = ({ wish, profile }: WishCardView): number | null =>
  profile === null || profile.year === wish.year ? null : profile.year;

/** The language its profile is in, when that needs saying: another one than the person reads in. */
export const profileInAnother = (card: WishCardView, locale: string) =>
  foreignProfile({ insight: sourcedProfile(card)?.insight ?? null }, locale);

/** What "Sources & reliability" asks of a page: this wine's facts, without a drinking window or a price. */
export const sourcedCard = (card: WishCardView): SourcedPage => ({
  vintageId: card.wish.wineId,
  wine: {
    id: card.wish.wineId,
    type: card.wish.type,
    countryCode: card.wish.countryCode,
    region: card.wish.region,
    appellation: card.wine.appellation,
  },
  image: card.image,
  backImage: null,
  drink: { source: "estimate", from: null, until: null },
  bottles: Array.from({ length: card.wish.inCellar }, () => ({ priceCents: null })),
  opened: [],
  tastings: card.tastings,
});

export const sourcedProfile = ({ profile }: WishCardView): SourcedInsight | null =>
  profile && {
    insight: {
      output: profile.output,
      model: "",
      generatedAt: profile.generatedAt,
      language: profile.language ?? null,
    },
    valuation: null,
    myValueCents: null,
  };
