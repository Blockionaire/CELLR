import { describe, expect, it } from "vitest";
import {
  buildStats,
  decadeOf,
  moneyComparison,
  pressingWindows,
  ringSegments,
  stageCounts,
  valueKnown,
  valueLineShape,
  valueOverTime,
  windowAxis,
  type StatsBottle,
  type StatsInput,
} from "./stats";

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

describe("an empty cellar", () => {
  it("is all zeros and nothing invented", () => {
    const s = buildStats(input());
    expect(s).toMatchObject({ bottleCount: 0, wineCount: 0, openedCount: 0 });
    expect(s.money).toEqual({
      spentCents: null,
      pricedCount: 0,
      averagePriceCents: null,
      worthCents: null,
      valuedCount: 0,
      leftOut: { unknown: 0, otherCurrency: 0 },
      gainCents: null,
      comparedCount: 0,
    });
    expect(s.byType).toEqual([]);
    expect(s.openedByMonth).toHaveLength(12);
    expect(s.readyByYear).toHaveLength(15);
    expect(s.topRated).toEqual([]);
  });
});

describe("what is in the cellar", () => {
  const bottles = [
    bottle({ vintageId: "v1", wineId: "w1" }),
    bottle({ vintageId: "v1", wineId: "w1" }),
    bottle({
      vintageId: "v2",
      wineId: "w2",
      producer: "Bollinger",
      wineName: "Special",
      type: "sparkling",
      year: null,
      region: "Champagne",
      priceCents: null,
    }),
    bottle({
      vintageId: "v3",
      wineId: "w3",
      producer: "Antinori",
      wineName: "Tignanello",
      year: 2018,
      region: "Tuscany",
      countryCode: "IT",
      priceCents: 9000,
    }),
  ];
  const s = buildStats(input({ bottles }));

  it("counts bottles and wines", () => {
    expect(s.bottleCount).toBe(4);
    expect(s.wineCount).toBe(3);
  });
  it("splits by type, country, decade and producer, biggest first", () => {
    expect(s.byType).toEqual([
      { key: "red", count: 3 },
      { key: "sparkling", count: 1 },
    ]);
    expect(s.byCountry).toEqual([
      { key: "FR", count: 3 },
      { key: "IT", count: 1 },
    ]);
    expect(s.byDecade).toEqual([
      { key: "2010s", count: 3 },
      { key: "nv", count: 1 },
    ]);
    expect(s.byProducer[0]).toEqual({ key: "Margaux", count: 2 });
  });
  it("a price of zero is no price: a present is not a cheap bottle, nor all gain", () => {
    const values = [{ vintageId: "v1", valueCents: 5000 }];
    const { money } = buildStats(
      input({
        bottles: [
          bottle({ priceCents: 3000 }),
          bottle({ priceCents: 0 }),
          bottle({ priceCents: 0, currency: "SEK" }),
        ],
        values,
      }),
    );
    expect(money).toMatchObject({
      spentCents: 3000,
      pricedCount: 1,
      averagePriceCents: 3000,
      comparedCount: 1,
      gainCents: 2000,
    });
    // nor one in another currency
    expect(money.uncounted).toBeUndefined();
  });

  it("adds up what was paid from the prices that are known", () => {
    expect(s.money).toMatchObject({
      spentCents: 15000,
      pricedCount: 3,
      averagePriceCents: 5000,
    });
  });
  it("puts every bottle in a stage of its window, and non-vintage in 'unknown'", () => {
    expect(s.byPhase.reduce((n, p) => n + p.count, 0)).toBe(4);
    expect(s.byPhase.find((p) => p.key === "unknown")).toEqual({ key: "unknown", count: 1 });
  });
  it("says in which years bottles are drinkable and at their best", () => {
    expect(s.readyByYear[0]!.year).toBe(2026);
    const total = s.readyByYear.reduce((n, y) => n + y.ready, 0);
    expect(total).toBeGreaterThan(0);
    for (const y of s.readyByYear) expect(y.peak).toBeLessThanOrEqual(y.ready);
  });
  it("limits the long lists", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      bottle({
        vintageId: `v${i}`,
        wineId: `w${i}`,
        producer: `P${String(i).padStart(2, "0")}`,
        countryCode: String.fromCharCode(65 + i) + "X",
      }),
    );
    const big = buildStats(input({ bottles: many }));
    expect(big.byCountry).toHaveLength(8);
    expect(big.byProducer).toHaveLength(5);
  });
});

describe("worth", () => {
  const bottles = [
    bottle({ vintageId: "v1", priceCents: 3000 }),
    bottle({ vintageId: "v1", priceCents: 3000 }),
    bottle({ vintageId: "v2", wineId: "w2", priceCents: null }),
    bottle({ vintageId: "v3", wineId: "w3", priceCents: 1000 }),
  ];
  it("counts each bottle at its vintage's value, and compares only where there is a price too", () => {
    const s = buildStats(
      input({
        bottles,
        values: [
          { vintageId: "v1", valueCents: 5000 },
          { vintageId: "v2", valueCents: 2000 },
        ],
      }),
    );
    expect(s.money.worthCents).toBe(5000 + 5000 + 2000);
    expect(s.money.valuedCount).toBe(3);
    // v1 twice: paid 6000, worth 10000. v2 has no price, so it is left out of the comparison.
    expect(s.money.gainCents).toBe(4000);
    expect(s.money.comparedCount).toBe(2);
  });
  it("puts a looked-up value on 75 cl bottles only, and says how many bottles the total leaves out", () => {
    const s = buildStats(
      input({
        bottles: [
          bottle({ vintageId: "v1", priceCents: 3000 }),
          bottle({ vintageId: "v1", priceCents: 9000, formatMl: 1500 }),
          bottle({ vintageId: "v2", wineId: "w2", priceCents: 9000, formatMl: 1500 }),
          bottle({ vintageId: "v3", wineId: "w3", priceCents: 1000 }),
          bottle({ vintageId: "v4", wineId: "w4", priceCents: 1000 }),
        ],
        values: [
          { vintageId: "v1", valueCents: 5000, currency: "EUR" },
          // the household's own, of the magnums they have
          { vintageId: "v2", valueCents: 14000, currency: null },
          { vintageId: "v3", valueCents: 20000, currency: "SEK" },
        ],
      }),
    );
    expect(s.money).toMatchObject({
      worthCents: 19000,
      valuedCount: 2,
      leftOut: { unknown: 2, otherCurrency: 1 },
      gainCents: 19000 - 12000,
      comparedCount: 2,
    });
  });
  it("is null when nothing has a value", () => {
    expect(buildStats(input({ bottles })).money).toMatchObject({
      worthCents: null,
      gainCents: null,
    });
  });
});

describe("what was drunk", () => {
  const opened = (openedAt: string) => ({
    vintageId: "v1",
    producer: "M",
    wineName: "P",
    type: "red" as const,
    year: 2015,
    openedAt,
  });
  it("counts the last twelve months, oldest first, and ignores older ones", () => {
    const s = buildStats(
      input({
        opened: [
          opened("2026-10-01T10:00:00Z"),
          opened("2026-10-11T10:00:00Z"),
          opened("2026-09-30T23:59:00Z"),
          opened("2025-11-02T10:00:00Z"),
          opened("2025-10-31T10:00:00Z"),
        ],
      }),
    );
    expect(s.openedByMonth[0]).toEqual({ month: "2025-11", count: 1 });
    expect(s.openedByMonth.at(-1)).toEqual({ month: "2026-10", count: 2 });
    expect(s.openedByMonth.find((m) => m.month === "2026-09")!.count).toBe(1);
    expect(s.openedCount).toBe(5); // all of them, not just this year
  });
});

describe("what people thought", () => {
  const bottles = [
    bottle({ vintageId: "v1" }),
    bottle({ vintageId: "v2", wineId: "w2", wineName: "White", type: "white" }),
  ];
  it("averages half-star scores per wine, best first, and per type", () => {
    const s = buildStats(
      input({
        bottles,
        scores: [
          { vintageId: "v1", score: 9 },
          { vintageId: "v1", score: 10 },
          { vintageId: "v2", score: 6 },
        ],
      }),
    );
    expect(s.topRated[0]).toMatchObject({ vintageId: "v1", stars: 4.8, ratings: 2 });
    expect(s.topRated[1]).toMatchObject({ vintageId: "v2", stars: 3, ratings: 1 });
    expect(s.ratingByType).toEqual([
      { type: "red", stars: 4.8, ratings: 1 },
      { type: "white", stars: 3, ratings: 1 },
    ]);
  });
  it("can name a wine that is already drunk, and leaves out one it knows nothing about", () => {
    const s = buildStats(
      input({
        opened: [
          {
            vintageId: "gone",
            producer: "Old",
            wineName: "Finished",
            type: "red",
            year: 2010,
            openedAt: "2026-01-01T00:00:00Z",
          },
        ],
        scores: [
          { vintageId: "gone", score: 8 },
          { vintageId: "nobody-knows", score: 10 },
        ],
      }),
    );
    expect(s.topRated.map((t) => t.vintageId)).toEqual(["gone"]);
  });
});

describe("decades", () => {
  it("names them", () => {
    expect([2024, 2019, 1998, 1955, null].map(decadeOf)).toEqual([
      "2020s",
      "2010s",
      "1990s",
      "older",
      "nv",
    ]);
  });
});

describe("what the cellar was worth over time", () => {
  const now = new Date("2026-10-18T12:00:00Z");
  const spans = [
    { vintageId: "a", from: "2026-07-10T00:00:00Z", until: null },
    { vintageId: "a", from: "2026-07-10T00:00:00Z", until: "2026-09-05T00:00:00Z" }, // opened in September
    { vintageId: "b", from: "2026-09-01T00:00:00Z", until: null },
  ];
  const points = [
    { vintageId: "a", cents: 5000, valuedAt: "2026-08-15T00:00:00Z" },
    { vintageId: "a", cents: 6000, valuedAt: "2026-10-01T00:00:00Z" },
  ];

  it("counts the bottles that were there each month at the value known then", () => {
    const months = valueOverTime({
      spans,
      points,
      own: new Map(),
      today: new Map(),
      now,
      months: 6,
    });
    expect(months).toEqual([
      // before the first lookup the first one stands in
      { month: "2026-07", cents: 10000, bottles: 2, valued: 2 },
      { month: "2026-08", cents: 10000, bottles: 2, valued: 2 },
      // one bottle of a opened; b has no value at all
      { month: "2026-09", cents: 5000, bottles: 2, valued: 1 },
      { month: "2026-10", cents: 6000, bottles: 2, valued: 1 },
    ]);
  });

  it("your own value counts over any lookup, and today's value stands in where nothing was looked up", () => {
    const months = valueOverTime({
      spans,
      points,
      own: new Map([["a", 9000]]),
      today: new Map([["b", 2000]]),
      now,
      months: 1,
    });
    expect(months).toEqual([{ month: "2026-10", cents: 11000, bottles: 2, valued: 2 }]);
  });

  it("a looked-up value is no magnum's, then as now; your own is what you have", () => {
    const magnums = [
      { vintageId: "a", from: "2026-09-01T00:00:00Z", until: null, formatMl: 1500 },
      { vintageId: "b", from: "2026-09-01T00:00:00Z", until: null, formatMl: 1500 },
    ];
    expect(
      valueOverTime({
        spans: magnums,
        points,
        own: new Map([["b", 14000]]),
        today: new Map(),
        now,
        months: 1,
      }),
    ).toEqual([{ month: "2026-10", cents: 14000, bottles: 2, valued: 1 }]);
  });

  it("is empty without bottles or without any value", () => {
    expect(valueOverTime({ spans: [], points, own: new Map(), today: new Map(), now })).toEqual([]);
    expect(valueOverTime({ spans, points: [], own: new Map(), today: new Map(), now })).toEqual([]);
  });
});

describe("how the numbers are shown", () => {
  it("puts the stages in the order of a wine's life, only those with bottles", () => {
    expect(
      stageCounts([
        { key: "unknown", count: 4 },
        { key: "peak", count: 2 },
        { key: "young", count: 1 },
        { key: "past", count: 0 },
      ]),
    ).toEqual([
      { key: "young", count: 1 },
      { key: "peak", count: 2 },
      { key: "unknown", count: 4 },
    ]);
  });

  const money = {
    spentCents: 10_000,
    pricedCount: 2,
    averagePriceCents: 5000,
    worthCents: 11_200,
    valuedCount: 2,
    gainCents: 1200,
    comparedCount: 2,
  };
  it("compares paid and worth only over the very same bottles", () => {
    expect(moneyComparison(money)).toEqual({ comparable: true, gainShare: 0.12 });
    expect(moneyComparison({ ...money, pricedCount: 3 })).toEqual({
      comparable: false,
      gainShare: null,
    });
    expect(moneyComparison({ ...money, spentCents: 0 }).comparable).toBe(false);
    expect(moneyComparison({ ...money, worthCents: null, gainCents: null }).comparable).toBe(false);
  });

  const wine = (
    wineName: string,
    urgency: number,
    window: [number | null, number | null] = [2024, 2030],
    uncertain = false,
  ) => ({ wineName, drink: { from: window[0], until: window[1], uncertain, urgency } });
  it("lists the most pressing windows first, by name when equal, and leaves out the unsure ones", () => {
    const list = pressingWindows(
      [
        wine("Zinfandel", 1),
        wine("Barolo", 2),
        wine("Aglianico", 1),
        wine("Unsure", 0, [2010, 2012], true),
        wine("No window", 0, [null, null]),
      ],
      2,
    );
    expect(list.map((r) => r.item.wineName)).toEqual(["Aglianico", "Zinfandel"]);
    expect(list[0]).toMatchObject({ from: 2024, until: 2030 });
  });

  it("gives the windows one axis that holds today and every window, with at most six years written", () => {
    const { at, ticks } = windowAxis([{ from: 2020, until: 2039 }], 2026.5);
    expect(at(2020)).toBe(0);
    expect(at(2040)).toBe(100);
    expect(at(2030)).toBe(50);
    expect(at(1990)).toBe(0);
    expect(ticks).toEqual([2020, 2025, 2030, 2035, 2040]);
    expect(windowAxis([], 2026.5).ticks).toEqual([2026, 2027, 2028, 2029, 2030]);
  });

  it("draws a line from the lowest amount to the highest, and a flat one in the middle", () => {
    const rising = valueLineShape([100, 200, 300], { width: 100, height: 50, pad: 5 });
    expect(rising.points).toEqual([
      { x: 5, y: 45 },
      { x: 50, y: 25 },
      { x: 95, y: 5 },
    ]);
    expect(rising.line).toBe("M5.0,45.0 L50.0,25.0 L95.0,5.0");
    expect(rising.area).toBe("M5.0,45.0 L50.0,25.0 L95.0,5.0 L95.0,50 L5.0,50 Z");
    expect(rising).toMatchObject({ min: 100, max: 300 });
    const flat = valueLineShape([100, 100], { width: 100, height: 50, pad: 5 });
    expect(flat.points.map((p) => p.y)).toEqual([25, 25]);
    expect(valueLineShape([]).points).toEqual([]);
  });

  it("tells a month without a known value from an empty cellar, which was worth nothing", () => {
    expect(valueKnown({ bottles: 3, valued: 0 })).toBe(false);
    expect(valueKnown({ bottles: 3, valued: 1 })).toBe(true);
    expect(valueKnown({ bottles: 0, valued: 0 })).toBe(true);
  });

  it("breaks the line where an amount is not known: no zero, and no line across it", () => {
    const box = { width: 100, height: 50, pad: 5 };
    const gap = valueLineShape([100, 300, null, 200, null], box);
    expect(gap.points).toEqual([
      { x: 5, y: 45 },
      { x: 27.5, y: 5 },
      { x: 50, y: null },
      { x: 72.5, y: 25 },
      { x: 95, y: null },
    ]);
    expect(gap.line).toBe("M5.0,45.0 L27.5,5.0 M72.5,25.0");
    expect(gap.area).toBe("M5.0,45.0 L27.5,5.0 L27.5,50 L5.0,50 Z M72.5,25.0 L72.5,50 L72.5,50 Z");
    // a month with nothing on either side is a dot; the lowest amount is one that is known
    expect(gap.alone).toEqual([{ x: 72.5, y: 25 }]);
    expect(gap).toMatchObject({ min: 100, max: 300 });
    expect(valueLineShape([null, null], box)).toMatchObject({ line: "", area: "", alone: [] });
    // a cellar that was worth nothing is known, and drawn
    expect(valueLineShape([0, 100], box).line).toBe("M5.0,45.0 L95.0,5.0");
  });

  it("splits a ring by share, with a gap between the parts and none for a single one", () => {
    const [a, b] = ringSegments([1, 3], 100);
    expect(a).toEqual({ dash: 22, rest: 78, offset: -1.5 });
    expect(b).toEqual({ dash: 72, rest: 28, offset: -26.5 });
    expect(ringSegments([5], 100)[0]).toMatchObject({ dash: 100, rest: 0 });
  });
});
