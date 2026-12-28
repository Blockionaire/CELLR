import { describe, expect, it } from "vitest";
import { averagePrice } from "./cellar";
import { currentValueCurrency, type InsightOutput, type Valuation } from "./insights";
import {
  bottlePrice,
  countsIn,
  purchasePriceStart,
  splitByCurrency,
  worthAgainstPaid,
} from "./money";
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
      // the bottle of v2, whose value nobody knows
      leftOut: { unknown: 1, otherCurrency: 0 },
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
      // every bottle has a value; what is left out here is prices
      leftOut: { unknown: 0, otherCurrency: 0 },
    });
  });

  it("a value in another currency is not known here", () => {
    const s = buildStats(
      input({
        bottles: [bottle({ vintageId: "v1", priceCents: 3000, currency: "EUR" })],
        values: [{ vintageId: "v1", valueCents: 99000, currency: "SEK" }],
      }),
    );
    expect(s.money).toMatchObject({
      worthCents: null,
      valuedCount: 0,
      gainCents: null,
      leftOut: { unknown: 0, otherCurrency: 1 },
    });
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

/** A household that keeps euros, with one bottle bought for SEK 200 before it switched. */
const SEK_BOTTLE = { priceCents: 20000, currency: "SEK" };
const EUR_BOTTLE = { priceCents: 2450, currency: "EUR" };

describe("one bottle's own price", () => {
  it("keeps the currency it was entered in: SEK 200 never shows as €200", () => {
    const shown = bottlePrice(SEK_BOTTLE, "EUR", "en")!;
    expect(shown).toContain("SEK");
    expect(shown).not.toContain("€");
    expect(bottlePrice(EUR_BOTTLE, "EUR", "en")).toBe("€24.50");
  });

  it("is in the household's currency when it has none of its own, and absent without a price", () => {
    expect(bottlePrice({ priceCents: 2450, currency: null }, "EUR", "en")).toBe("€24.50");
    expect(bottlePrice({ priceCents: 2450 }, "EUR", "en")).toBe("€24.50");
    expect(bottlePrice({ priceCents: null, currency: "SEK" }, "EUR", "en")).toBeNull();
  });
});

describe("worth against paid", () => {
  it("is a share of what was paid when both are in one currency", () => {
    expect(
      worthAgainstPaid({ cents: 3000, currency: "EUR" }, { cents: 2400, currency: "EUR" }),
    ).toBe(0.25);
    // an amount without a currency of its own is the household's
    expect(
      worthAgainstPaid({ cents: 3000, currency: null }, { cents: 2400, currency: "EUR" }),
    ).toBe(0.25);
  });

  it("is never worked out across currencies, nor without both, nor against nothing paid", () => {
    expect(
      worthAgainstPaid({ cents: 30000, currency: "SEK" }, { cents: 2400, currency: "EUR" }),
    ).toBeNull();
    expect(
      worthAgainstPaid({ cents: null, currency: "EUR" }, { cents: 2400, currency: "EUR" }),
    ).toBeNull();
    expect(
      worthAgainstPaid({ cents: 3000, currency: "EUR" }, { cents: null, currency: "EUR" }),
    ).toBeNull();
    expect(
      worthAgainstPaid({ cents: 3000, currency: "EUR" }, { cents: 0, currency: "EUR" }),
    ).toBeNull();
  });
});

describe("where the price editor starts", () => {
  it("one currency: a shared price is offered, exactly as before; different prices start empty and are kept", () => {
    expect(purchasePriceStart([EUR_BOTTLE, EUR_BOTTLE], "EUR")).toEqual({
      cents: 2450,
      keepWhenEmpty: false,
      otherCurrency: null,
    });
    // a price without a currency of its own is the household's: still one shared price
    expect(
      purchasePriceStart([EUR_BOTTLE, { priceCents: 2450, currency: null }], "EUR").cents,
    ).toBe(2450);
    expect(purchasePriceStart([EUR_BOTTLE, { priceCents: 3000, currency: "EUR" }], "EUR")).toEqual({
      cents: null,
      keepWhenEmpty: true,
      otherCurrency: null,
    });
    expect(
      purchasePriceStart([{ priceCents: null, currency: null }, { priceCents: null }], "EUR"),
    ).toEqual({ cents: null, keepWhenEmpty: false, otherCurrency: null });
    expect(purchasePriceStart([], "EUR")).toEqual({
      cents: null,
      keepWhenEmpty: false,
      otherCurrency: null,
    });
  });

  it("never offers a price in another currency next to the household's symbol, and keeps it when left empty", () => {
    expect(purchasePriceStart([SEK_BOTTLE], "EUR")).toEqual({
      cents: null,
      keepWhenEmpty: true,
      otherCurrency: "SEK",
    });
    expect(purchasePriceStart([SEK_BOTTLE, SEK_BOTTLE], "EUR").otherCurrency).toBe("SEK");
    // the same number in two currencies is not one shared price
    expect(purchasePriceStart([{ priceCents: 2450, currency: "SEK" }, EUR_BOTTLE], "EUR")).toEqual({
      cents: null,
      keepWhenEmpty: true,
      otherCurrency: null,
    });
  });
});

describe("the currency a wine's value is in", () => {
  const valuation = (currency: string): Valuation => ({
    lowCents: 25000,
    highCents: 35000,
    currency,
    basis: "",
    sources: [],
    valuedAt: "2026-12-01T00:00:00.000Z",
  });
  const withAiValue = (currency: string) => ({
    output: {
      value: { lowCents: 1000, highCents: 2000, currency, basis: "" },
    } as unknown as InsightOutput,
    model: "m",
    generatedAt: "2026-12-01T00:00:00.000Z",
  });

  it("is the household's for its own value, else the looked-up value's, else the AI's: never relabelled", () => {
    const base = { currency: "EUR", insight: withAiValue("USD"), valuation: valuation("SEK") };
    expect(currentValueCurrency({ ...base, myValueCents: 2000 })).toBe("EUR");
    expect(currentValueCurrency({ ...base, myValueCents: null })).toBe("SEK");
    expect(currentValueCurrency({ ...base, myValueCents: null, valuation: null })).toBe("USD");
    expect(
      currentValueCurrency({ currency: "EUR", insight: null, myValueCents: null, valuation: null }),
    ).toBe("EUR");
  });
});
