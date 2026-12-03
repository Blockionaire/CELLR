import { describe, expect, it } from "vitest";
import type { CellarItem } from "./cellar";
import { GATHERINGS, type Gathering } from "./experiences/quantity";
import type { ChatMessage } from "./sommelier";
import { matrixQuestions } from "./sommelier-stock.fixtures";
import {
  mayStillSuffice,
  stockOutcome,
  pourNeed,
  pourNeedFor,
  stockAdvice,
  stockVerdict,
  wineStock,
  type PourNeed,
} from "./sommelier-stock";

/**
 * THE PLANNER'S NUMBERS ARE THE ANSWER'S NUMBERS (Sommelier Interactive UX, blueprint §3.3). The interactive planner
 * works from numbers (people, glasses each, the gathering) where the answer worked from words. Both go through the
 * same two functions, `pourNeedFor` and `stockVerdict`; these tests hold the two paths to each other:
 *
 *  - for the questions and the stocks behind every need and verdict case of the existing stock tests
 *    (sommelier-stock.test.ts, apps/web's service-stock.test.ts and e2e/sommelier-stock.spec.ts), the numbers read
 *    from the words give, through the numeric path, a result deep-equal to the text path's;
 *  - over a matrix of people, glasses, gatherings and stocks, `stockVerdict` is what `stockAdvice` returns.
 */

const drink = {
  source: "estimate",
  reliable: false,
  uncertain: false,
  phase: "peak",
  from: 2020,
  until: 2032,
  urgency: 5,
  yearsUntilOpen: null,
  yearsLeft: 6,
  position: 0.5,
} as const;
const wine = (n: number, over: Partial<CellarItem> = {}): CellarItem => ({
  vintageId: `v${n}`,
  wineId: `w${n}`,
  producer: `Producer ${n}`,
  wineName: `Wine ${n}`,
  type: "red",
  year: 2018,
  region: "Tuscany",
  countryCode: "IT",
  count: 2,
  places: ["Fridge"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: { ...drink },
  ...over,
});
const kept = (count: number, formats?: Array<{ ml: number; count: number }>) => ({
  count,
  title: "Anniversary",
  on: null,
  ...(formats ? { formats } : {}),
});
const MAGNUM_AND_TWO = [
  { ml: 1500, count: 1 },
  { ml: 750, count: 2 },
];

/** The stocks of the existing tests, by the case they come from. */
const TEST_STOCKS: Array<[string, CellarItem]> = [
  ["tignanello: 6, 2 reserved", wine(3, { count: 6, reserved: kept(2) })],
  ["exactly enough: 4, 1 reserved", wine(10, { count: 4, reserved: kept(1) })],
  ["four half bottles", wine(11, { count: 4, formats: [{ ml: 375, count: 4 }] })],
  [
    "a magnum and a 75 cl bottle",
    wine(12, {
      count: 2,
      formats: [
        { ml: 1500, count: 1 },
        { ml: 750, count: 1 },
      ],
    }),
  ],
  ["three half bottles", wine(30, { count: 3, formats: [{ ml: 375, count: 3 }] })],
  [
    "reserved size recorded: the magnum",
    wine(70, {
      count: 3,
      formats: MAGNUM_AND_TWO,
      reserved: kept(1, [{ ml: 1500, count: 1 }]),
    }),
  ],
  [
    "reserved size recorded: a 75 cl",
    wine(71, { count: 3, formats: MAGNUM_AND_TWO, reserved: kept(1, [{ ml: 750, count: 1 }]) }),
  ],
  [
    "reserved size not recorded",
    wine(72, { count: 3, formats: MAGNUM_AND_TWO, reserved: kept(1) }),
  ],
  [
    "a recorded size that does not add up",
    wine(73, { count: 3, formats: MAGNUM_AND_TWO, reserved: kept(1, [{ ml: 375, count: 1 }]) }),
  ],
  // service-stock.test.ts and e2e/sommelier-stock.spec.ts
  ["the service's Tignanello", wine(1, { count: 3, reserved: kept(1), formats: MAGNUM_AND_TWO })],
  ["six bottles, none reserved", wine(80, { count: 6 })],
  ["one bottle", wine(81, { count: 1 })],
  ["none left", wine(82, { count: 0 })],
  ["every bottle reserved", wine(83, { count: 2, reserved: kept(2) })],
];

const person = (text: string): ChatMessage => ({ role: "user", text });
const sommelier = (text: string): ChatMessage => ({ role: "assistant", text });
const REPORTED =
  "Hoeveel flessen heb ik nodig voor 6 personen en hoeveel daarvan liggen er al in mijn kelder?";

/** The conversations behind every `pourNeed` case of the existing tests that states a number of people. */
const TEST_QUESTIONS: ChatMessage[][] = [
  [person(REPORTED)],
  [person("do I have enough of it for six")],
  [person("Heb ik genoeg voor een receptie met 10 personen?")],
  [person("Heb ik hier genoeg van voor 6 personen, 2 glazen per persoon?")],
  [person("We are 8 and drink two glasses each"), person("enough of this one?")],
  [
    person("We zijn met 8 zaterdag"),
    sommelier("De Tignanello."),
    person("Hoeveel heb ik hiervan?"),
  ],
  [person("for 6 people")],
  [person("Heb ik hier genoeg van voor 10 personen, 1,5 glas per persoon?")],
  [person("Enough of it for 10 people at 1.5 glasses each?")],
  [person("Heb ik hier genoeg van voor 10 personen, anderhalf glas per persoon?")],
  [person("Heb ik hier genoeg van voor een receptie met 9 personen?")],
  [person("Heb ik hier genoeg van voor 4 personen?")],
  [person("Hoeveel flessen heb ik nodig voor 6 personen? Het wordt een lange avond van 5 uur.")],
  [
    person("Vertel me eens over de Tignanello."),
    sommelier("De Tignanello 2018 is een krachtige Toscaan, nu op dronk."),
    person(REPORTED),
  ],
  ...matrixQuestions().map((q) => [person(q.text)]),
];

/** A need's three numbers, as the planner holds them: glasses are the person's own, or none (the rule). */
const numbersOf = (need: PourNeed) => ({
  guests: need.guests,
  glassesEach: need.basis === "stated" ? need.glassesEach : null,
  gathering: need.gathering,
});

describe("the text path and the numeric path give the same need", () => {
  const needs = TEST_QUESTIONS.flatMap((messages) => {
    const need = pourNeed(messages);
    return need ? [{ messages, need }] : [];
  });

  it("covers the existing cases: every gathering, the rule and stated glasses, halves of a glass", () => {
    expect(needs.length).toBeGreaterThan(200);
    expect(new Set(needs.map((n) => n.need.gathering))).toEqual(new Set(GATHERINGS));
    expect(new Set(needs.map((n) => n.need.basis))).toEqual(new Set(["rule", "stated"]));
    expect(needs.some((n) => n.need.glassesEach === 1.5)).toBe(true);
  });

  it("for every question of the existing tests that states people", () => {
    for (const { messages, need } of needs)
      expect(pourNeedFor(numbersOf(need)), messages.at(-1)!.text).toEqual(need);
  });

  it("and the same verdict against every stock of the existing tests", () => {
    for (const { need } of needs)
      for (const [name, item] of TEST_STOCKS) {
        const text = stockAdvice({ kind: "wine", item, from: "conversation" }, need);
        const numeric = stockVerdict(wineStock(item), pourNeedFor(numbersOf(need)));
        expect(numeric, `${name}, ${need.guests} people`).toEqual(text.enough);
      }
  });

  it("the cases the existing tests state, by their numbers", () => {
    expect(pourNeedFor({ guests: 6, glassesEach: null, gathering: "dinner" })).toEqual({
      guests: 6,
      gathering: "dinner",
      glassesEach: 3,
      basis: "rule",
      glassesPerBottle: 6,
      bottles: 3,
    });
    expect(pourNeedFor({ guests: 9, glassesEach: null, gathering: "reception" })).toEqual({
      guests: 9,
      gathering: "reception",
      glassesEach: 2,
      basis: "rule",
      glassesPerBottle: 6,
      bottles: 3,
    });
    expect(pourNeedFor({ guests: 6, glassesEach: 2, gathering: "dinner" })).toMatchObject({
      basis: "stated",
      bottles: 2,
    });
    expect(pourNeedFor({ guests: 10, glassesEach: 1.5, gathering: "dinner" }).bottles).toBe(3);
    expect(pourNeedFor({ guests: 6, glassesEach: null, gathering: "long-evening" }).bottles).toBe(
      5,
    );
    const six = pourNeedFor({ guests: 6, glassesEach: null, gathering: "dinner" });
    const verdict = (name: string) =>
      stockVerdict(wineStock(TEST_STOCKS.find(([n]) => n === name)![1]), six);
    expect(verdict("tignanello: 6, 2 reserved")).toEqual({ verdict: "more", short: 0, spare: 1 });
    expect(verdict("exactly enough: 4, 1 reserved")).toEqual({
      verdict: "exact",
      short: 0,
      spare: 0,
    });
    expect(verdict("four half bottles")).toEqual({ verdict: "short", short: 1, spare: 0 });
    expect(verdict("a magnum and a 75 cl bottle").verdict).toBe("exact");
    // Which size is reserved is not recorded: counted cautiously with the least that may be free.
    expect(verdict("reserved size not recorded")).toEqual({ verdict: "short", short: 1, spare: 0 });
    expect(verdict("reserved size recorded: a 75 cl")).toEqual({
      verdict: "exact",
      short: 0,
      spare: 0,
    });
  });
});

describe("the numeric need on its own", () => {
  it("never fewer than one bottle, rounded up, and a float's last digit cannot tip it over", () => {
    expect(pourNeedFor({ guests: 1, glassesEach: 0.5, gathering: "dinner" }).bottles).toBe(1);
    // 12 × 0.5 ÷ 6 is exactly one bottle; 13 × 0.5 is one glass more.
    expect(pourNeedFor({ guests: 12, glassesEach: 0.5, gathering: "dinner" }).bottles).toBe(1);
    expect(pourNeedFor({ guests: 13, glassesEach: 0.5, gathering: "dinner" }).bottles).toBe(2);
    // 0.1 + 0.2 style sums: 7 × 1.2 = 8.399999… glasses is not a 2nd bottle's worth more than 8.4.
    expect(pourNeedFor({ guests: 5, glassesEach: 1.2, gathering: "dinner" }).bottles).toBe(1);
    expect(pourNeedFor({ guests: 500, glassesEach: 12, gathering: "dinner" }).bottles).toBe(1000);
  });

  it("the rule is shown as the half glass it is counted with", () => {
    for (const gathering of GATHERINGS) {
      const need = pourNeedFor({ guests: 7, glassesEach: null, gathering });
      expect(need.basis).toBe("rule");
      expect(need.glassesEach * 2).toBe(Math.round(need.glassesEach * 2));
      expect(need.bottles).toBe(Math.max(1, Math.ceil((7 * need.glassesEach) / 6 - 1e-9)));
    }
  });

  it("holds people to the range the app counts for, as whole people", () => {
    expect(pourNeedFor({ guests: 0, glassesEach: 3, gathering: "dinner" }).guests).toBe(1);
    expect(pourNeedFor({ guests: 9999, glassesEach: 3, gathering: "dinner" }).guests).toBe(500);
    expect(pourNeedFor({ guests: 6.4, glassesEach: 3, gathering: "dinner" }).guests).toBe(6);
  });

  it("holds glasses to ½–12, the range the words are read in", () => {
    const glasses = (glassesEach: number) =>
      pourNeedFor({ guests: 6, glassesEach, gathering: "dinner" });
    expect(glasses(0)).toMatchObject({ glassesEach: 0.5, basis: "stated", bottles: 1 });
    expect(glasses(-3).glassesEach).toBe(0.5);
    expect(glasses(40)).toMatchObject({ glassesEach: 12, bottles: 12 });
    expect(glasses(0.5).glassesEach).toBe(0.5);
    expect(glasses(12).glassesEach).toBe(12);
    expect(glasses(1.5).glassesEach).toBe(1.5);
  });

  it("what is no number is never counted with: one person, and the rule for the glasses", () => {
    const rule = pourNeedFor({ guests: 6, glassesEach: null, gathering: "dinner" });
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(pourNeedFor({ guests: 6, glassesEach: bad, gathering: "dinner" })).toEqual(rule);
      const one = pourNeedFor({ guests: bad, glassesEach: 2, gathering: "dinner" });
      expect(one).toMatchObject({ guests: 1, glassesEach: 2, bottles: 1 });
    }
    const nothing = pourNeedFor({ guests: NaN, glassesEach: NaN, gathering: "reception" });
    expect(Number.isFinite(nothing.bottles) && Number.isFinite(nothing.glassesEach)).toBe(true);
    expect(nothing).toMatchObject({ guests: 1, basis: "rule" });
  });
});

describe("possibly short: the reserved size is unknown and the most that may be free would do", () => {
  const stockOf = (name: string) => wineStock(TEST_STOCKS.find(([n]) => n === name)![1]);
  const need = (guests: number) => pourNeedFor({ guests, glassesEach: null, gathering: "dinner" });

  it("2 to 3 free: short for three bottles by the cautious count, but 3 may be free", () => {
    const unknown = stockOf("reserved size not recorded");
    expect(unknown).toMatchObject({ standardFreeExact: 2, standardFreeMax: 3 });
    expect(stockVerdict(unknown, need(6)).verdict).toBe("short");
    expect(mayStillSuffice(unknown, need(6))).toBe(true);
    // Four bottles needed: short whichever bottle is reserved.
    expect(stockVerdict(unknown, need(8)).verdict).toBe("short");
    expect(mayStillSuffice(unknown, need(8))).toBe(false);
    // Enough already by the cautious count: nothing to hedge.
    expect(mayStillSuffice(unknown, need(4))).toBe(false);
  });

  it("one choice for every place that words it: stockOutcome", () => {
    const unknown = stockOf("reserved size not recorded");
    expect(stockOutcome(unknown, need(6))).toEqual({
      outcome: "possiblyShort",
      short: 1,
      spare: 0,
    });
    expect(stockOutcome(unknown, need(8))).toEqual({ outcome: "short", short: 2, spare: 0 });
    expect(stockOutcome(unknown, need(4)).outcome).toBe("exact");
    expect(stockOutcome(unknown, need(2))).toEqual({ outcome: "more", short: 0, spare: 1 });
    // Everywhere else it is the verdict, with the verdict's numbers.
    for (const [name, item] of TEST_STOCKS)
      for (let guests = 1; guests <= 30; guests++) {
        const stock = wineStock(item);
        const { verdict, short, spare } = stockVerdict(stock, need(guests));
        const out = stockOutcome(stock, need(guests));
        expect([out.short, out.spare], name).toEqual([short, spare]);
        expect(out.outcome, name).toBe(
          mayStillSuffice(stock, need(guests)) ? "possiblyShort" : verdict,
        );
      }
  });

  it("never when what is free is exact", () => {
    for (const name of [
      "reserved size recorded: the magnum",
      "four half bottles",
      "tignanello: 6, 2 reserved",
      "none left",
    ])
      for (let guests = 1; guests <= 30; guests++)
        expect(mayStillSuffice(stockOf(name), need(guests)), name).toBe(false);
  });
});

describe("stockVerdict is what stockAdvice returns, over a matrix", () => {
  /** Stocks with halves, magnums and reserved bottles whose size is and is not recorded. */
  const stocks: CellarItem[] = [];
  let n = 100;
  const SIZES: Array<Array<{ ml: number; count: number }> | undefined> = [
    undefined,
    [{ ml: 375, count: 3 }],
    [{ ml: 1500, count: 2 }],
    [
      { ml: 1500, count: 1 },
      { ml: 750, count: 2 },
    ],
    [
      { ml: 1500, count: 2 },
      { ml: 750, count: 3 },
      { ml: 375, count: 4 },
    ],
    [
      { ml: 3000, count: 1 },
      { ml: 500, count: 2 },
    ],
  ];
  for (const formats of SIZES) {
    const count = formats ? formats.reduce((s, f) => s + f.count, 0) : 6;
    for (const reserved of [0, 1, 2, count]) {
      const base = { count, ...(formats ? { formats } : {}) };
      // Size of the reserved bottles unknown.
      stocks.push(wine(n++, { ...base, ...(reserved > 0 ? { reserved: kept(reserved) } : {}) }));
      // Size known: taken from the smallest size that has enough bottles.
      const smallest = formats?.toReversed().find((f) => f.count >= reserved);
      if (reserved > 0 && smallest)
        stocks.push(
          wine(n++, {
            ...base,
            reserved: kept(reserved, [{ ml: smallest.ml, count: reserved }]),
          }),
        );
    }
  }
  stocks.push(wine(n++, { count: 0 }));

  it("has the stocks it claims: unknown and known reserved sizes, halves and magnums", () => {
    const counted = stocks.map(wineStock);
    expect(counted.some((s) => s.standardFreeMax !== undefined)).toBe(true);
    expect(counted.some((s) => s.reservedFormats !== undefined)).toBe(true);
    expect(counted.some((s) => s.formats.some((f) => f.ml === 375))).toBe(true);
    expect(counted.some((s) => s.formats.some((f) => f.ml === 1500))).toBe(true);
    expect(counted.some((s) => (s.standardFreeExact ?? 0) % 1 !== 0)).toBe(true);
    expect(counted.some((s) => s.free === 0)).toBe(true);
  });

  it("people 1–30 × glasses 0.5–12 (and the rule) × every gathering × every stock", () => {
    const glasses: Array<number | null> = [null];
    for (let g = 0.5; g <= 12; g += 0.5) glasses.push(g);
    let compared = 0;
    const verdicts = new Set<string>();
    for (const item of stocks) {
      const stock = wineStock(item);
      for (const gathering of GATHERINGS as readonly Gathering[])
        for (let guests = 1; guests <= 30; guests++)
          for (const glassesEach of glasses) {
            const need = pourNeedFor({ guests, glassesEach, gathering });
            const advice = stockAdvice({ kind: "wine", item, from: "conversation" }, need);
            const verdict = stockVerdict(stock, need);
            if (
              verdict.verdict !== advice.enough!.verdict ||
              verdict.short !== advice.enough!.short ||
              verdict.spare !== advice.enough!.spare
            )
              expect(verdict, `${item.vintageId} ${gathering} ${guests} × ${glassesEach}`).toEqual(
                advice.enough,
              );
            // The verdict says what its numbers say, in 75 cl bottles.
            const free = stock.standardFreeExact ?? stock.standardFree;
            if (verdict.verdict === "short") expect(verdict.short).toBeGreaterThan(0);
            else expect(verdict.short).toBe(0);
            if (verdict.verdict === "more") expect(verdict.spare).toBeGreaterThan(0);
            else expect(verdict.spare).toBe(0);
            expect(Math.abs(free - need.bottles - (verdict.spare - verdict.short))).toBeLessThan(
              0.011,
            );
            verdicts.add(verdict.verdict);
            compared++;
          }
    }
    expect(compared).toBe(stocks.length * GATHERINGS.length * 30 * glasses.length);
    expect(verdicts).toEqual(new Set(["short", "exact", "more"]));
  });
});
