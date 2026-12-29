import { describe, expect, it } from "vitest";
import { countryName } from "./countries";
import {
  groupWishes,
  saysWhoAdded,
  searchWishes,
  sortWishes,
  wishedWines,
  WISH_GROUPINGS,
  WISH_SORTS,
} from "./wish-list";
import { nearestVintage, type WishlistItem } from "./wishlist";

const wish = (over: Partial<WishlistItem> & { id: string }): WishlistItem => ({
  wineId: `w-${over.id}`,
  producer: "Maker",
  wineName: over.id,
  type: "red",
  region: "Bordeaux",
  countryCode: "FR",
  year: null,
  note: null,
  maxPriceCents: null,
  inCellar: 0,
  addedAt: "2026-12-01T10:00:00Z",
  addedBy: { mine: true, name: "Ann" },
  ...over,
});
const country = (code: string | null) => countryName(code, "en");
const names = (wines: readonly { wineName: string }[]) => wines.map((w) => w.wineName);

const LIST = [
  wish({ id: "a", wineId: "w1", wineName: "Ébène", year: 2018, maxPriceCents: 4000 }),
  wish({ id: "b", wineName: "Barolo", region: "Piedmont", countryCode: "IT", inCellar: 2 }),
  wish({ id: "c", wineId: "w1", wineName: "Ébène", note: "from the market", maxPriceCents: 900 }),
  wish({ id: "d", wineName: "Cava", type: "sparkling", region: null, countryCode: null }),
  wish({ id: "e", wineId: "w1", wineName: "Ébène", year: 2020 }),
  wish({
    id: "f",
    wineName: "Azul",
    type: "white",
    countryCode: "ES",
    region: "Rueda",
    maxPriceCents: 1000,
  }),
];

describe("one card per wine", () => {
  it("puts any vintage and the years of one wine together, where its newest wish stood", () => {
    const wines = wishedWines(LIST);
    expect(names(wines)).toEqual(["Ébène", "Barolo", "Cava", "Azul"]);
    expect(wines[0]!.wishes.map((w) => w.year)).toEqual([null, 2020, 2018]);
    // nothing is lost, and the answer itself is left as it was
    expect(wines.flatMap((w) => w.wishes)).toHaveLength(LIST.length);
    expect(LIST.map((w) => w.id)).toEqual(["a", "b", "c", "d", "e", "f"]);
  });
});

describe("searching", () => {
  const found = (query: string) => names(searchWishes(wishedWines(LIST), query, country));
  it("finds a wine by any of its words, without accents: maker, name, region, country, year, note", () => {
    expect(found("ebene")).toEqual(["Ébène"]);
    expect(found("italy")).toEqual(["Barolo"]);
    expect(found("2018")).toEqual(["Ébène"]);
    expect(found("market maker")).toEqual(["Ébène"]);
    expect(found("rueda")).toEqual(["Azul"]);
    expect(found("ann")).toHaveLength(4);
    expect(found("nothing like it")).toEqual([]);
    expect(found("  ")).toHaveLength(4);
  });
});

describe("sorting", () => {
  const order = (sort: (typeof WISH_SORTS)[number]) => names(sortWishes(wishedWines(LIST), sort));
  it("by newest, name and price; a wine without a price comes last both ways", () => {
    expect(order("recent")).toEqual(["Ébène", "Barolo", "Cava", "Azul"]);
    expect(order("name")).toEqual(["Azul", "Barolo", "Cava", "Ébène"]);
    expect(order("priceLow")).toEqual(["Azul", "Ébène", "Barolo", "Cava"]);
    expect(order("priceHigh")).toEqual(["Ébène", "Azul", "Barolo", "Cava"]);
  });
  it("never drops a wine", () => {
    for (const sort of WISH_SORTS) expect(order(sort)).toHaveLength(4);
  });
});

describe("grouping", () => {
  const grouped = (by: (typeof WISH_GROUPINGS)[number], currency = "EUR") =>
    groupWishes(wishedWines(LIST), by, { country, currency });
  const shape = (by: (typeof WISH_GROUPINGS)[number]) =>
    grouped(by).map((g) => [g.of, names(g.wines)]);

  it("by kind, in CELLR's own order", () => {
    expect(shape("type")).toEqual([
      [{ by: "type", type: "red" }, ["Ébène", "Barolo"]],
      [{ by: "type", type: "white" }, ["Azul"]],
      [{ by: "type", type: "sparkling" }, ["Cava"]],
    ]);
  });
  it("by country and region, by name, what is not known last", () => {
    expect(shape("country").map(([of]) => of)).toEqual([
      { by: "country", countryCode: "FR" },
      { by: "country", countryCode: "IT" },
      { by: "country", countryCode: "ES" },
      { by: "country", countryCode: null },
    ]);
    expect(shape("region").map(([of]) => of)).toEqual([
      { by: "region", region: "Bordeaux" },
      { by: "region", region: "Piedmont" },
      { by: "region", region: "Rueda" },
      { by: "region", region: null },
    ]);
  });
  it("by price, a price on the edge in the band that starts there, without a price last", () => {
    expect(shape("price")).toEqual([
      [{ by: "price", band: { fromCents: 1000, belowCents: 2000 } }, ["Azul"]],
      [{ by: "price", band: { fromCents: 3500, belowCents: 6000 } }, ["Ébène"]],
      [{ by: "price", band: null }, ["Barolo", "Cava"]],
    ]);
    // the steps are the household's currency's own
    expect(grouped("price", "CZK")[0]!.of).toMatchObject({ band: { fromCents: 0 } });
  });
  it("by what is in the cellar already", () => {
    expect(shape("cellar")).toEqual([
      [{ by: "cellar", have: false }, ["Ébène", "Cava", "Azul"]],
      [{ by: "cellar", have: true }, ["Barolo"]],
    ]);
  });
  it("holds every wine once, whatever the grouping, with a key of its own for each group", () => {
    for (const by of WISH_GROUPINGS) {
      const groups = grouped(by);
      expect(groups.flatMap((g) => names(g.wines)).sort()).toEqual(
        ["Azul", "Barolo", "Cava", "Ébène"].sort(),
      );
      expect(new Set(groups.map((g) => g.key)).size).toBe(groups.length);
    }
    expect(groupWishes([], "none", { country, currency: "EUR" })).toEqual([]);
  });
});

describe("who added what", () => {
  it("is said once someone else added something, never to a person alone or by an older server", () => {
    expect(saysWhoAdded(LIST)).toBe(false);
    expect(saysWhoAdded([...LIST, wish({ id: "g", addedBy: { mine: false, name: null } })])).toBe(
      true,
    );
    expect(saysWhoAdded([wish({ id: "g", addedBy: null })])).toBe(false);
    const old = wish({ id: "h" });
    delete old.addedBy;
    expect(saysWhoAdded([old])).toBe(false);
  });
});

describe("the vintage that says most about a wish", () => {
  const years = (...all: (number | null)[]) => all.map((year) => ({ year }));
  it("is the wished one, else the nearest, the newer of two as near; for any vintage the newest", () => {
    expect(nearestVintage(2016, years(2010, 2016, 2020))?.year).toBe(2016);
    expect(nearestVintage(2016, years(2010, 2014, 2018, null))?.year).toBe(2018);
    expect(nearestVintage(null, years(null, 2012, 2019))?.year).toBe(2019);
    expect(nearestVintage(2016, years(null))?.year).toBeNull();
    expect(nearestVintage(null, [])).toBeUndefined();
  });
});
