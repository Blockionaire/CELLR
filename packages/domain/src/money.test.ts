import { describe, expect, it } from "vitest";
import { averagePrice } from "./cellar";
import { countsIn, splitByCurrency } from "./money";
import { buildStats, type StatsBottle, type StatsInput } from "./stats";

/** Amounts of different currencies are never added: totals count the household's currency only (money.ts). */

describe("which amounts count in a total", () => {
  it("the household's currency, and an amount without one of its own", () => {
    expect(countsIn("EUR", "EUR")).toBe(true);
    expect(countsIn("EUR", null)).toBe(true);
    expect(countsIn("EUR", undefined)).toBe(true);
    expect(countsIn("EUR", "SEK")).toBe(false);
  });

  it("says what was left out per currency, most first", () => {
    const items = ["EUR", "SEK", null, "GBP", "SEK", "EUR"].map((currency) => ({ currency }));
    const { counted, uncounted } = splitByCurrency(items, "EUR", (i) => i.currency);
    expect(counted).toHaveLength(3);
    expect(uncounted).toEqual([
      { currency: "SEK", count: 2 },
      { currency: "GBP", count: 1 },
    ]);
  });
});

const now = new Date("2026-10-12T12:00:00Z");
const bottle = (over: Partial<StatsBottle> = {}): StatsBottle => ({
  vintageId: "v1",
  wineId: "w1",
  producer: "Margaux",
  wineName: "Pavillon",
  type: "red",
  year: 2015,
  region: "Bordeaux",
  appellation: null,
  countryCode: "FR",
  priceCents: 3000,
  ...over,
});
const input = (over: Partial<StatsInput> = {}): StatsInput => ({
  bottles: [],
  opened: [],
  scores: [],
  values: [],
  currency: "EUR",
  now,
  ...over,
});

describe("the cellar in numbers, with prices in more than one currency", () => {
  it("one currency: the very same figures with or without the bottles' own currency", () => {
    const bottles = [
      bottle({ vintageId: "v1", priceCents: 3000 }),
      bottle({ vintageId: "v2", priceCents: 5000 }),
      bottle({ vintageId: "v3", priceCents: null }),
    ];
    const values = [
      { vintageId: "v1", valueCents: 4000 },
      { vintageId: "v3", valueCents: 9000 },
    ];
    const before = buildStats(input({ bottles, values }));
    const labelled = buildStats(
      input({
        bottles: bottles.map((b) => ({ ...b, currency: b.priceCents === null ? null : "EUR" })),
        values: values.map((v) => ({ ...v, currency: "EUR" })),
      }),
    );
    expect(labelled).toEqual(before);
    expect(before.money).toEqual({
      spentCents: 8000,
      pricedCount: 2,
      averagePriceCents: 4000,
      worthCents: 13000,
      valuedCount: 2,
      gainCents: 1000,
      comparedCount: 1,
    });
    expect(before.money.uncounted).toBeUndefined();
  });

  it("another currency is left out of what was spent, the average and worth against paid, and said", () => {
    const s = buildStats(
      input({
        bottles: [
          bottle({ vintageId: "v1", priceCents: 3000, currency: "EUR" }),
          bottle({ vintageId: "v2", priceCents: 50000, currency: "SEK" }),
          bottle({ vintageId: "v2", priceCents: 40000, currency: "SEK" }),
        ],
        values: [
          { vintageId: "v1", valueCents: 4000, currency: "EUR" },
          { vintageId: "v2", valueCents: 60000 }, // no currency of its own: the household's
        ],
      }),
    );
    expect(s.currency).toBe("EUR");
    expect(s.money).toEqual({
      spentCents: 3000,
      pricedCount: 1,
      averagePriceCents: 3000,
      worthCents: 124000,
      valuedCount: 3,
      // only the bottle with both a price and a value in euros is compared
      gainCents: 1000,
      comparedCount: 1,
      uncounted: [{ currency: "SEK", count: 2 }],
    });
  });

  it("a value in another currency is not known here", () => {
    const s = buildStats(
      input({
        bottles: [bottle({ vintageId: "v1", priceCents: 3000, currency: "EUR" })],
        values: [{ vintageId: "v1", valueCents: 99000, currency: "SEK" }],
      }),
    );
    expect(s.money).toMatchObject({ worthCents: null, valuedCount: 0, gainCents: null });
  });
});

describe("the mean price of a wine's bottles", () => {
  it("without a currency: as before", () => {
    expect(averagePrice([{ priceCents: 2000 }, { priceCents: 3000 }])).toBe(2500);
  });
  it("in the household's currency only", () => {
    const bottles = [
      { priceCents: 2000, currency: "EUR" },
      { priceCents: 30000, currency: "SEK" },
      { priceCents: 3000, currency: null },
    ];
    expect(averagePrice(bottles, "EUR")).toBe(2500);
    expect(averagePrice(bottles, "SEK")).toBe(16500); // a price without a currency counts as the household's
    expect(averagePrice([{ priceCents: 30000, currency: "SEK" }], "EUR")).toBeNull();
  });
});
