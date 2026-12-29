import { describe, expect, it } from "vitest";
import {
  FRIDGE_BRANDS,
  FRIDGE_MODELS,
  fridgeLayout,
  fridgeModel,
  fridgeName,
  fridgeStructure,
  searchFridgeModels,
} from "./fridge-models";
import { defaultStorageConfig, StorageConfigSchema } from "./storage-config";

const sum = (n: readonly number[]) => n.reduce((a, b) => a + b, 0);
const names = (query: string, brand?: Parameters<typeof searchFridgeModels>[1]) =>
  searchFridgeModels(query, brand).map(fridgeName);

/** The makers' own sites: a product page or data sheet is read there and nowhere else. */
const OWN_SITE: Record<(typeof FRIDGE_BRANDS)[number], string> = {
  Caso: "caso-design.de",
  Climadiff: "climadiff.com",
  EuroCave: "eurocave.nl",
  Haier: "haier-europe.com",
  "La Sommelière": "lasommeliere.com",
  Liebherr: "liebherr.com",
};
const onSite = (url: string, site: string) => {
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" && (hostname === site || hostname.endsWith(`.${site}`));
};

describe("the ready-made wine fridges", () => {
  it.each(FRIDGE_MODELS.map((m) => [fridgeName(m), m] as const))(
    "%s: its rows add up to what the maker states, and it can be made",
    (_, m) => {
      const { rowBottles, rows, cols, spareSpots, zones, template } = fridgeLayout(m);
      expect(sum(rowBottles)).toBe(m.bottles);
      for (const zone of m.zones)
        if (zone.bottles !== undefined) expect(sum(zone.levels.flat())).toBe(zone.bottles);
      expect(rowBottles.every((n) => Number.isInteger(n) && n > 0)).toBe(true);
      // the grid holds every bottle; what it has too many is exactly the narrower rows
      expect(rows).toBe(rowBottles.length);
      expect(spareSpots).toBe(sum(rowBottles.map((n) => cols - n)));
      // every shelf the maker counts is there, and at most the bottom of each zone besides
      const levels = sum(m.zones.map((z) => z.levels.length));
      expect(levels - m.shelves).toBeGreaterThanOrEqual(0);
      expect(levels - m.shelves).toBeLessThanOrEqual(m.zones.length);
      // the zones follow the rows
      expect(zones.map((z) => sum(rowBottles.slice(z.fromRow - 1, z.toRow)))).toEqual(
        m.zones.map((z) => sum(z.levels.flat())),
      );
      const config = {
        structure: fridgeStructure(m),
        appearance: defaultStorageConfig(template).appearance,
      };
      expect(StorageConfigSchema.safeParse(config).success).toBe(true);
    },
  );

  it("names where each fact was read, on the maker's own site or in its own manual, and when", () => {
    for (const m of FRIDGE_MODELS) {
      expect(m.checkedOn).toMatch(/^20\d\d-\d\d-\d\d$/);
      const products = m.sources.filter((s) => s.kind === "product");
      const plans = m.sources.filter((s) => s.kind === "plan");
      expect(products.length, m.id).toBeGreaterThan(0);
      expect(plans.length, m.id).toBeGreaterThan(0);
      for (const s of m.sources) {
        expect(new URL(s.url).protocol).toBe("https:");
        // a manual read elsewhere is marked as such, and a product page never is one
        expect(onSite(s.url, OWN_SITE[m.brand]), s.url).toBe(s.copyAtShop !== true);
      }
      expect(products.every((s) => !s.copyAtShop)).toBe(true);
    }
  });

  it("has every model once, under a brand of the list, brand by brand and small to large", () => {
    expect(new Set(FRIDGE_MODELS.map((m) => m.id)).size).toBe(FRIDGE_MODELS.length);
    expect(new Set(FRIDGE_MODELS.map(fridgeName)).size).toBe(FRIDGE_MODELS.length);
    expect([...new Set(FRIDGE_MODELS.map((m) => m.brand))]).toEqual([...FRIDGE_BRANDS]);
    for (const brand of FRIDGE_BRANDS) {
      const bottles = FRIDGE_MODELS.filter((m) => m.brand === brand).map((m) => m.bottles);
      expect(bottles.length).toBeGreaterThanOrEqual(4);
      expect(bottles).toEqual([...bottles].sort((a, b) => a - b));
    }
  });

  it("does not say what a zone is set to: that is its owner's", () => {
    for (const m of FRIDGE_MODELS)
      expect(fridgeLayout(m).zones.every((z) => z.targetTempC === null)).toBe(true);
  });

  it("lays out a two-zone fridge row by row", () => {
    const m = fridgeModel("liebherr-ewtgb-1683")!;
    expect(fridgeLayout(m)).toEqual({
      template: "cooler_dual",
      rows: 7,
      cols: 5,
      zones: [
        { fromRow: 1, toRow: 2, purpose: "serving", targetTempC: null },
        { fromRow: 3, toRow: 7, purpose: "storage", targetTempC: null },
      ],
      rowBottles: [5, 5, 5, 4, 5, 4, 5],
      spareSpots: 2,
    });
    expect(fridgeModel("no-such-fridge")).toBeNull();
  });
});

describe("searching a wine fridge", () => {
  it("finds a model number however it is spaced, dotted or written", () => {
    for (const q of ["WTes 1672", "wtes1672", "WTES-1672", "liebherr 1672", "1672 liebherr"])
      expect(names(q), q).toEqual(["Liebherr WTes 1672"]);
    expect(names("ecs812z")).toEqual(["La Sommelière ECS81.2Z"]);
    expect(names("v059")).toEqual(["EuroCave Compact V-059V3"]);
    expect(names("7713")).toEqual(["Caso WineDeluxe WD 24"]);
  });

  it("finds a brand with and without its accents, and a part of a number", () => {
    expect(names("la sommeliere")).toHaveLength(6);
    expect(names("Sommelière smart 52")).toEqual([
      "La Sommelière SMART52",
      "La Sommelière SMART52DZ",
    ]);
    expect(names("", "Haier")).toHaveLength(4);
    expect(names("52", "Climadiff")).toEqual(["Climadiff CEPAGE52F", "Climadiff CEPAGE52DZF"]);
  });

  it("gives everything for nothing typed, and nothing for a fridge it does not know", () => {
    expect(names("  ")).toHaveLength(FRIDGE_MODELS.length);
    expect(names("-")).toHaveLength(FRIDGE_MODELS.length);
    expect(names("Bosch KSW")).toEqual([]);
  });
});
