import { matchesSearch, normalizeText, WINE_TYPES, type WineType } from "./cellar";
import { priceSteps } from "./cellar-figures";
import { newestVintageFirst, type WishlistItem } from "./wishlist";

/**
 * THE WISHLIST AS A LIST TO LOOK THROUGH: one card per wine (the wishes for "any vintage" and for a year of the same
 * wine together), found by a search, in a chosen order, and in groups. Everything is worked out from the answer of
 * `GET /wishlist`, so it needs no request.
 */

/** One wine on the list, with every wish for it. */
export interface WishedWine {
  wineId: string;
  producer: string;
  wineName: string;
  type: WineType;
  region: string | null;
  countryCode: string | null;
  inCellar: number;
  /** "Any vintage" first, then the years, newest first. Never empty. */
  wishes: WishlistItem[];
}

/** The wishes by wine, each wine where its newest wish stands in the server's order (the newest first). */
export function wishedWines(items: readonly WishlistItem[]): WishedWine[] {
  const wines = new Map<string, WishedWine>();
  for (const item of items) {
    const known = wines.get(item.wineId);
    if (known) known.wishes.push(item);
    else
      wines.set(item.wineId, {
        wineId: item.wineId,
        producer: item.producer,
        wineName: item.wineName,
        type: item.type,
        region: item.region,
        countryCode: item.countryCode,
        inCellar: item.inCellar,
        wishes: [item],
      });
  }
  for (const wine of wines.values())
    wine.wishes.sort((a, b) =>
      a.year === null || b.year === null
        ? (a.year ?? -1) - (b.year ?? -1)
        : newestVintageFirst(a, b),
    );
  return [...wines.values()];
}

/** The wines in which every word typed appears: maker, name, years, region, country, notes and who added it. */
export const searchWishes = (
  wines: readonly WishedWine[],
  query: string,
  /** The country in the person's language. */
  country: (code: string | null) => string | null,
): WishedWine[] =>
  wines.filter((wine) =>
    matchesSearch(
      [
        wine.producer,
        wine.wineName,
        wine.region ?? "",
        country(wine.countryCode) ?? "",
        ...wine.wishes.flatMap((wish) => [
          wish.year === null ? "" : String(wish.year),
          wish.note ?? "",
          wish.addedBy?.name ?? "",
        ]),
      ],
      query,
    ),
  );

export const WISH_SORTS = ["recent", "name", "producer", "priceLow", "priceHigh"] as const;
export type WishSort = (typeof WISH_SORTS)[number];

/** The most any of its wishes would pay; null when none says. */
export const wishPrice = (wine: WishedWine): number | null =>
  wine.wishes.reduce<number | null>(
    (most, { maxPriceCents: price }) => (price === null ? most : Math.max(most ?? price, price)),
    null,
  );

/** In the chosen order; wines the order says nothing about (no price) come last, whichever way it runs. */
export function sortWishes(wines: readonly WishedWine[], sort: WishSort): WishedWine[] {
  const text = (a: string, b: string) => normalizeText(a).localeCompare(normalizeText(b), "en");
  const byName = (a: WishedWine, b: WishedWine) =>
    text(a.wineName, b.wineName) || text(a.producer, b.producer);
  const byPrice = (direction: 1 | -1) => (a: WishedWine, b: WishedWine) => {
    const [x, y] = [wishPrice(a), wishPrice(b)];
    if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
    return direction * (x - y) || byName(a, b);
  };
  const compare: Record<WishSort, (a: WishedWine, b: WishedWine) => number> = {
    recent: () => 0, // the order they come in; sorting keeps equals where they are
    name: byName,
    producer: (a, b) => text(a.producer, b.producer) || text(a.wineName, b.wineName),
    priceLow: byPrice(1),
    priceHigh: byPrice(-1),
  };
  return [...wines].sort(compare[sort]);
}

export const WISH_GROUPINGS = ["none", "type", "country", "region", "price", "cellar"] as const;
export type WishGrouping = (typeof WISH_GROUPINGS)[number];

/** What a group is about; `null` inside means "not known", and such a group always comes last. */
export type WishGroupOf =
  | { by: "none" }
  | { by: "type"; type: WineType }
  | { by: "country"; countryCode: string | null }
  | { by: "region"; region: string | null }
  /** By the most it may cost: from this much, and less than `belowCents` (null: no end). Null: no price said. */
  | { by: "price"; band: { fromCents: number; belowCents: number | null } | null }
  | { by: "cellar"; have: boolean };

export interface WishGroup {
  key: string;
  of: WishGroupOf;
  wines: WishedWine[];
}

/**
 * The wines in groups, each in the order they came in. Kinds as everywhere in CELLR, countries and regions by name,
 * prices from low to high, and what is not in the cellar yet before what is. No empty group.
 */
export function groupWishes(
  wines: readonly WishedWine[],
  by: WishGrouping,
  { country, currency }: { country: (code: string | null) => string | null; currency: string },
): WishGroup[] {
  if (by === "none") return wines.length ? [{ key: "none", of: { by }, wines: [...wines] }] : [];
  const steps = [0, ...priceSteps(currency)];
  /** The group a wine belongs to, and where that group stands: by number first, then by name. */
  const place = (wine: WishedWine): { of: WishGroupOf; at: number; name: string } => {
    switch (by) {
      case "type":
        return { of: { by, type: wine.type }, at: WINE_TYPES.indexOf(wine.type), name: "" };
      case "country": {
        const { countryCode } = wine;
        const name = country(countryCode) ?? "";
        return { of: { by, countryCode }, at: countryCode === null ? 1 : 0, name };
      }
      case "region": {
        const region = wine.region?.trim() || null;
        return { of: { by, region }, at: region === null ? 1 : 0, name: region ?? "" };
      }
      case "price": {
        const price = wishPrice(wine);
        if (price === null) return { of: { by, band: null }, at: steps.length, name: "" };
        const at = steps.findLastIndex((from) => price >= from);
        const band = { fromCents: steps[at]!, belowCents: steps[at + 1] ?? null };
        return { of: { by, band }, at, name: "" };
      }
      case "cellar": {
        const have = wine.inCellar > 0;
        return { of: { by, have }, at: have ? 1 : 0, name: "" };
      }
    }
  };
  const groups = new Map<string, WishGroup & { at: number; name: string }>();
  for (const wine of wines) {
    const { of, at, name } = place(wine);
    const key = `${by}:${at}:${normalizeText(name)}`;
    const group = groups.get(key);
    if (group) group.wines.push(wine);
    else groups.set(key, { key, of, at, name, wines: [wine] });
  }
  return [...groups.values()]
    .sort((a, b) => a.at - b.at || normalizeText(a.name).localeCompare(normalizeText(b.name), "en"))
    .map(({ key, of, wines: inIt }) => ({ key, of, wines: inIt }));
}

/** Whether the list says who added what: as soon as someone else than the person looking added something. */
export const saysWhoAdded = (items: readonly WishlistItem[]): boolean =>
  items.some((item) => item.addedBy && !item.addedBy.mine);
