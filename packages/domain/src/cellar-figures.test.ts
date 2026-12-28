import { describe, expect, it } from "vitest";
import {
  cellarFigures,
  priceSteps,
  SPENDING_YEARS,
  vintageBars,
  type BottleLife,
  type FigureBottle,
  type FiguresInput,
} from "./cellar-figures";
import { buildStats } from "./stats";

const now = new Date("2026-12-24T12:00:00Z");
const bottle = (over: Partial<FigureBottle> = {}): FigureBottle => ({
  vintageId: "v1",
  producer: "Domaine A",
  wineName: "Rouge",
  year: 2018,
  priceCents: 2000,
  ...over,
});
const life = (over: Partial<BottleLife> = {}): BottleLife => ({
  purchasedAt: "2025-03-14",
  priceCents: 2000,
  addedAt: "2024-01-01T00:00:00Z",
  openedAt: null,
  ...over,
});
const figures = (over: Partial<FiguresInput> = {}) =>
  cellarFigures({ bottles: [], lives: [], values: [], currency: "EUR", now, ...over });
const times = <T>(n: number, item: T): T[] => Array.from({ length: n }, () => item);

describe("how much wine it is", () => {
  it("counts every bottle at its own size", () => {
    const { volume } = figures({
      bottles: [
        bottle(),
        bottle({ formatMl: 1500 }),
        bottle({ formatMl: 375 }),
        bottle({ formatMl: null }),
      ],
    });
    expect(volume).toEqual({ ml: 750 + 1500 + 375 + 750, otherSizes: 2 });
  });
});

describe("what a bottle cost", () => {
  it("averages 75 cl bottles with a price in the household's currency, and says what it leaves out", () => {
    const { prices } = figures({
      bottles: [
        bottle({ priceCents: 1000 }),
        bottle({ priceCents: 3000, currency: "EUR" }),
        bottle({ priceCents: 9000, formatMl: 1500 }),
        bottle({ priceCents: null }),
        bottle({ priceCents: 0 }),
        bottle({ priceCents: 25000, currency: "SEK" }),
      ],
    });
    expect(prices).toMatchObject({
      averageCents: 2000,
      counted: 2,
      otherSizes: 1,
      noPrice: 2,
      otherCurrency: 1,
    });
  });

  it("puts a price on the edge of a band in the dearer one, and keeps an empty band in the middle", () => {
    const { bands } = figures({
      bottles: [
        bottle({ priceCents: 1000 }),
        bottle({ priceCents: 1999 }),
        bottle({ priceCents: 3500 }),
      ],
    }).prices;
    expect(bands).toEqual([
      { fromCents: 1000, belowCents: 2000, count: 2 },
      { fromCents: 2000, belowCents: 3500, count: 0 },
      { fromCents: 3500, belowCents: 6000, count: 1 },
    ]);
  });

  it("has an open band at the top, and none at all without prices", () => {
    expect(figures({ bottles: [bottle({ priceCents: 50000 })] }).prices.bands).toEqual([
      { fromCents: 12000, belowCents: null, count: 1 },
    ]);
    expect(figures({ bottles: [bottle({ priceCents: null })] }).prices).toMatchObject({
      averageCents: null,
      bands: [],
    });
  });

  it("has bands in round amounts of a smaller currency", () => {
    expect(priceSteps("SEK")).toEqual([10000, 20000, 35000, 60000, 120000]);
    expect(priceSteps("CHF")).toEqual(priceSteps("EUR"));
  });
});

describe("the bottle that stands out", () => {
  const bottles = [
    bottle({ vintageId: "a", wineName: "Dear once", priceCents: 9000 }),
    bottle({ vintageId: "b", wineName: "Grew", priceCents: 2000 }),
    bottle({ vintageId: "c", wineName: "Magnum", priceCents: null, formatMl: 1500 }),
    bottle({ vintageId: "d", wineName: "Kronor", priceCents: 99000, currency: "SEK" }),
  ];
  const values = [
    { vintageId: "a", valueCents: 7000, currency: "EUR" },
    { vintageId: "b", valueCents: 12000, currency: "EUR" },
    { vintageId: "c", valueCents: 50000, currency: "EUR" },
    { vintageId: "d", valueCents: 990000, currency: "SEK" },
  ];

  it("keeps what is worth most apart from what cost most", () => {
    const { worthMost, costMost } = figures({ bottles, values });
    // the looked-up value of the magnum's wine is that of a 75 cl bottle, so it says nothing about the magnum
    expect(worthMost).toMatchObject({
      wineName: "Grew",
      cents: 12000,
      unknown: 1,
      otherCurrency: 1,
    });
    expect(costMost).toMatchObject({
      wineName: "Dear once",
      cents: 9000,
      noPrice: 1,
      otherCurrency: 1,
    });
  });

  it("lets the household's own value name a magnum", () => {
    const own = [
      ...values.filter((v) => v.vintageId !== "c"),
      { vintageId: "c", valueCents: 50000 },
    ];
    expect(figures({ bottles, values: own }).worthMost).toMatchObject({
      wineName: "Magnum",
      ml: 1500,
    });
  });

  it("never presents a price as worth", () => {
    const { worthMost, costMost } = figures({ bottles });
    expect(worthMost).toBeNull();
    expect(costMost).not.toBeNull();
  });
});

describe("what was spent per year", () => {
  it("counts by day of purchase, also a bottle that is gone, and shows a year without as zero", () => {
    const { spending } = figures({
      lives: [
        life({ purchasedAt: "2024-12-31", priceCents: 1500 }),
        life({ purchasedAt: "2024-01-01", priceCents: 500, openedAt: "2024-06-01T00:00:00Z" }),
        life({ purchasedAt: "2026-02-01", priceCents: 9000, formatMl: 1500 }),
        life({ purchasedAt: null }),
        life({ purchasedAt: "2062-01-01" }),
        life({ priceCents: null }),
        life({ priceCents: 5000, currency: "SEK" }),
      ],
    });
    expect(spending).toEqual({
      years: [
        { year: 2024, cents: 2000, bottles: 2 },
        { year: 2025, cents: 0, bottles: 0 },
        { year: 2026, cents: 9000, bottles: 1 },
      ],
      earlier: { cents: 0, bottles: 0 },
      counted: 3,
      noDate: 2,
      noPrice: 1,
      otherCurrency: 1,
    });
  });

  it("takes a purchase of today at New Year, wherever that is, and no later day of the new year", () => {
    const eve = new Date("2026-12-31T22:30:00Z"); // half past eleven in Amsterdam, and 2027 in Tokyo
    const bought = (purchasedAt: string) =>
      figures({ lives: [life({ purchasedAt })], now: eve }).spending;
    expect(bought("2027-01-01")).toMatchObject({
      noDate: 0,
      counted: 1,
      years: [{ year: 2027, cents: 2000, bottles: 1 }],
    });
    expect(bought("2027-01-02")).toMatchObject({ noDate: 1, counted: 0 });
    expect(bought("2026-12-31").years).toEqual([{ year: 2026, cents: 2000, bottles: 1 }]);
  });

  it("adds the years before the last ten together, so that nothing disappears", () => {
    const { years, earlier } = figures({
      lives: [life({ purchasedAt: "1998-05-01" }), life({ purchasedAt: "2010-05-01" }), life()],
    }).spending;
    expect(years).toHaveLength(SPENDING_YEARS);
    expect(years[0]!.year).toBe(2017);
    expect(earlier).toEqual({ cents: 4000, bottles: 2 });
  });
});

describe("how fast it is drunk", () => {
  const drunk = (n: number, over: Partial<BottleLife> = {}) =>
    times(n, life({ openedAt: "2026-10-05T19:00:00Z", ...over }));

  it("says how long the cellar lasts, by volume", () => {
    const { pace } = figures({ bottles: times(24, bottle()), lives: drunk(12) });
    expect(pace.opened).toBe(12);
    // 11.7 months, said and counted as 12: twelve bottles, one a month, and 24 last two years
    expect(pace.months).toBe(12);
    expect(pace.perMonth).toBe(1);
    expect(pace.lastsYears).toBe(2);
    const magnums = figures({ bottles: times(24, bottle({ formatMl: 1500 })), lives: drunk(12) });
    expect(magnums.pace.lastsYears).toBeCloseTo(2 * pace.lastsYears!, 5);
  });

  it("measures over the time the cellar has been kept", () => {
    const { pace } = figures({
      bottles: times(12, bottle()),
      lives: drunk(6, { addedAt: "2026-06-24T12:00:00Z" }),
    });
    expect(pace.months).toBeCloseTo(6, 1);
    expect(pace.perMonth).toBeCloseTo(1, 1);
  });

  it("does not foretell from two bottles or a few weeks, nor for an empty cellar", () => {
    const bottles = times(12, bottle());
    expect(figures({ bottles, lives: drunk(2) }).pace.lastsYears).toBeNull();
    const young = drunk(5, { addedAt: "2026-12-01T00:00:00Z", openedAt: "2026-12-10T00:00:00Z" });
    expect(figures({ bottles, lives: young }).pace.lastsYears).toBeNull();
    expect(figures({ lives: drunk(12) }).pace.lastsYears).toBeNull();
  });

  it("says a short window to a tenth, and the pace is that of the very months it says", () => {
    const { pace } = figures({
      bottles: times(12, bottle()),
      lives: times(3, life({ addedAt: "2026-11-11T12:00:00Z", openedAt: "2026-12-01T19:00:00Z" })),
    });
    expect(pace).toEqual({ opened: 3, months: 1.4, perMonth: 3 / 1.4, lastsYears: null });
  });

  it("is not slowed down by one old bottle in a young cellar", () => {
    const young = drunk(6, { addedAt: "2026-08-24T12:00:00Z" });
    const before = (openedAt: string) => life({ addedAt: "2026-08-24T12:00:00Z", openedAt });
    const bottles = times(12, bottle());
    const alone = figures({ bottles, lives: young }).pace;
    expect(alone).toMatchObject({ opened: 6, months: 4 });
    // opened years ago, or within the chart's months but long before the cellar was entered
    for (const old of ["2019-05-01T12:00:00Z", "2026-02-01T12:00:00Z"])
      expect(figures({ bottles, lives: [...young, before(old)] }).pace).toEqual(alone);
  });

  it("counts an earlier app's history from its own days, though it was entered today", () => {
    const { pace } = figures({
      bottles: times(12, bottle()),
      lives: ["2026-06-24", "2026-08-01", "2026-10-01"].map((day) =>
        life({ addedAt: "2026-12-24T11:00:00Z", openedAt: `${day}T12:00:00Z` }),
      ),
    });
    expect(pace).toMatchObject({ opened: 3, months: 6, perMonth: 0.5, lastsYears: 2 });
  });

  it("does not take a slow year after a long history for a young cellar", () => {
    const imported = (openedAt: string) => life({ addedAt: "2026-12-24T11:00:00Z", openedAt });
    const recent = ["2026-08-24", "2026-10-01", "2026-12-01"].map((d) =>
      imported(`${d}T12:00:00Z`),
    );
    const years = times(40, imported("2023-05-01T12:00:00Z"));
    const { pace } = figures({ bottles: times(12, bottle()), lives: [...years, ...recent] });
    // three in the chart's twelve months, not three in the four since the first of them
    expect(pace).toEqual({ opened: 3, months: 12, perMonth: 0.25, lastsYears: 4 });
    // also when fewer than three of that history lie within the chart
    const one = figures({ bottles: times(12, bottle()), lives: [...years, recent[0]!] }).pace;
    expect(one).toMatchObject({ opened: 1, months: 12 });
  });

  it("counts a bottle opened later today or this month as the chart does", () => {
    const lives = [
      ...drunk(2),
      life({ openedAt: "2026-12-24T18:00:00Z" }),
      life({ openedAt: "2026-12-31T12:00:00Z" }),
      life({ openedAt: "2027-01-01T00:00:00Z" }),
    ];
    const chart = buildStats({
      bottles: [],
      opened: lives.map((b) => ({
        vintageId: "v1",
        producer: "Domaine A",
        wineName: "Rouge",
        type: "red" as const,
        year: 2018,
        openedAt: b.openedAt!,
      })),
      scores: [],
      values: [],
      currency: "EUR",
      now,
    }).openedByMonth.reduce((sum, m) => sum + m.count, 0);
    expect(figures({ lives }).pace.opened).toBe(4);
    expect(chart).toBe(4);
  });

  it("leaves out what was opened before the window or lies in another month to come", () => {
    const lives = [
      ...drunk(3),
      life({ openedAt: "2025-12-31T23:00:00Z" }),
      life({ openedAt: "2027-01-01T00:00:00Z" }),
    ];
    expect(figures({ lives }).pace.opened).toBe(3);
  });

  it("has nothing to say, and no nonsense, without any bottle", () => {
    expect(figures().pace).toEqual({ opened: 0, months: 0, perMonth: 0, lastsYears: null });
  });
});

describe("the vintages", () => {
  it("counts bottles per year, oldest first, and those without a year apart", () => {
    const { vintages } = figures({
      bottles: [
        bottle({ year: 2020 }),
        bottle({ year: 1982 }),
        bottle({ year: 2020 }),
        bottle({ year: null }),
      ],
    });
    expect(vintages).toEqual({
      years: [
        { year: 1982, count: 1 },
        { year: 2020, count: 2 },
      ],
      none: 1,
    });
  });

  it("draws a bar per year while there are few, else one per five years with every bottle in it", () => {
    const years = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ year: 2008 + i, count: 1 }));
    expect(vintageBars(years(12))).toHaveLength(12);
    const bars = vintageBars(years(13));
    expect(bars).toEqual([
      { from: 2005, until: 2009, count: 2 },
      { from: 2010, until: 2014, count: 5 },
      { from: 2015, until: 2019, count: 5 },
      { from: 2020, until: 2024, count: 1 },
    ]);
  });
});
