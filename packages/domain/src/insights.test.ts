import { describe, expect, it } from "vitest";
import {
  BottleExtrasSchema,
  checkInsight,
  checkValuation,
  InsightOutputSchema,
  mergeInsight,
  myValueText,
  nextValuationAt,
  PROFILE_VERSION,
  profileAction,
  profileUpgrade,
  samePageKey,
  sourceNotes,
  valuationKind,
  valueBasisOf,
  valueSizeUnsure,
  valueWordsOf,
  checkOrigin,
  currentValueCents,
  daysUntil,
  reminderWhen,
  yearsText,
  type PriceMiss,
  type PriceMissReason,
  type RawInsight,
  type RawValuation,
  RawValuationSchema,
  type Valuation,
  type VintageInsightView,
} from "./insights";
import { formatRoughMoney } from "./format";

const raw: RawInsight = {
  summary: "A  ripe\nBordeaux.",
  style: "Full-bodied red",
  grapes: ["Merlot", "merlot", " Cabernet Franc ", ""],
  tasting: "Plum and cedar.",
  serving_temp_min_c: 16,
  serving_temp_max_c: 18,
  decant_minutes: 60,
  abv_percent: 13.5,
  pairings: ["Lamb", "Hard cheese"],
  aging: "Another decade.",
  body: 4,
  tannin: 4.4,
  sweetness: 1,
  acidity: 9,
  flavors: [
    { group: "black_fruit", notes: ["Blackcurrant", "plum", ""] },
    { group: "black_fruit", notes: ["Cherry"] },
    { group: "oak", notes: ["Cedar"] },
  ],
  pairing_kinds: ["lamb", "beef", "lamb"],
  drink_from_year: 2020,
  drink_until_year: 2035,
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Pauillac",
  confidence: "medium",
  evidence: "producer",
  sources: [],
};

describe("the AI's drinking window", () => {
  it("is kept when it is sane for the vintage", () => {
    expect(checkInsight(raw, 2015)!.drinkWindow).toEqual({ from: 2020, until: 2035 });
  });
  it("is dropped without a vintage year, when reversed, before the vintage or absurdly long", () => {
    expect(checkInsight(raw, null)!.drinkWindow).toBeNull();
    expect(
      checkInsight({ ...raw, drink_from_year: 2035, drink_until_year: 2020 }, 2015)!.drinkWindow,
    ).toBeNull();
    expect(checkInsight(raw, 2025)!.drinkWindow).toBeNull();
    expect(checkInsight({ ...raw, drink_until_year: 2200 }, 2015)!.drinkWindow).toBeNull();
  });
});

describe("where the wine is from, per the AI", () => {
  it("gives well-formed country, region and appellation", () => {
    expect(checkOrigin(raw, checkInsight(raw)!)).toEqual({
      countryCode: "FR",
      region: "Bordeaux",
      appellation: "Pauillac",
    });
  });
  it("gives nothing when the AI is unsure, and drops malformed values", () => {
    const low = { ...raw, confidence: "low" as const };
    expect(checkOrigin(low, checkInsight(low)!)).toEqual({});
    const bad = { ...raw, country_code: "France", region: " ", appellation: null };
    expect(checkOrigin(bad, checkInsight(bad)!)).toEqual({});
  });
  it("judges by the checked profile: a sure-sounding style estimate fills in nothing", () => {
    const loud = { ...raw, confidence: "high" as const, evidence: "style_estimate" as const };
    const checked = checkInsight(loud)!;
    expect(checked.confidence).toBe("low");
    expect(checkOrigin(loud, checked)).toEqual({});
  });
});

describe("bottle extras", () => {
  it("keeps who gave it only for a gift, and an occasion needs a name", () => {
    const parse = (v: unknown) => BottleExtrasSchema.safeParse(v);
    expect(
      parse({ acquiredHow: "gift", giftFrom: " Oma ", occasionTitle: null, occasionOn: null }),
    ).toMatchObject({ success: true, data: { giftFrom: "Oma" } });
    expect(
      parse({ acquiredHow: "bought", giftFrom: "Oma", occasionTitle: null, occasionOn: null }),
    ).toMatchObject({ success: true, data: { giftFrom: null } });
    expect(
      parse({ acquiredHow: null, giftFrom: null, occasionTitle: "", occasionOn: "2026-12-25" })
        .success,
    ).toBe(false);
    expect(
      parse({ acquiredHow: "stolen", giftFrom: null, occasionTitle: null, occasionOn: null })
        .success,
    ).toBe(false);
    expect(
      parse({ acquiredHow: null, giftFrom: null, occasionTitle: "x", occasionOn: "25-12-2026" })
        .success,
    ).toBe(false);
  });
});

describe("reminders", () => {
  it("counts calendar days, across months and leap days", () => {
    expect(daysUntil("2026-12-25", "2026-12-25")).toBe(0);
    expect(daysUntil("2026-12-25", "2026-12-20")).toBe(5);
    expect(daysUntil("2027-01-02", "2026-12-30")).toBe(3);
    expect(daysUntil("2028-03-01", "2028-02-28")).toBe(2);
    expect(daysUntil("2026-12-20", "2026-12-25")).toBe(-5);
  });
  it("says when", () => {
    expect([-1, 0, 1, 9].map(reminderWhen)).toEqual(["overdue", "today", "tomorrow", "days"]);
  });
});

describe("checking an AI profile", () => {
  it("tidies the text, the scales, the aromas and the dishes", () => {
    const out = checkInsight(raw)!;
    expect(out.summary).toBe("A ripe Bordeaux.");
    expect(out.grapes).toEqual(["Merlot", "Cabernet Franc"]);
    expect(out.serving).toEqual({ minC: 16, maxC: 18 });
    expect(out.structure).toEqual({ body: 4, tannin: 4, sweetness: 1, acidity: null });
    expect(out.flavors).toEqual([
      { group: "black_fruit", notes: ["Blackcurrant", "plum"] },
      { group: "oak", notes: ["Cedar"] },
    ]);
    expect(out.pairingKinds).toEqual(["lamb", "beef"]);
    expect(out.version).toBe(PROFILE_VERSION);
    expect(out.value).toBeNull();
    expect(out.confidence).toBe("medium");
  });
  it("drops what cannot be true", () => {
    expect(checkInsight({ ...raw, serving_temp_min_c: 40 })!.serving).toBeNull();
    expect(
      checkInsight({ ...raw, serving_temp_min_c: 18, serving_temp_max_c: 16 })!.serving,
    ).toBeNull();
    expect(checkInsight({ ...raw, decant_minutes: 9000 })!.decantMinutes).toBeNull();
    expect(checkInsight(raw)!.abvPercent).toBe(13.5);
    expect(checkInsight({ ...raw, abv_percent: 0 })!.abvPercent).toBeNull();
    expect(checkInsight({ ...raw, abv_percent: 70 })!.abvPercent).toBeNull();
    expect(checkInsight({ ...raw, abv_percent: null })!.abvPercent).toBeNull();
    expect(
      checkInsight({ ...raw, body: null, tannin: 0, sweetness: null, acidity: null })!.structure,
    ).toBeNull();
  });
  it("has nothing to keep without a summary", () => {
    expect(checkInsight({ ...raw, summary: "  \n " })).toBeNull();
  });
});

describe("a profile stays as it was written", () => {
  const stored = InsightOutputSchema.parse({
    summary: "The first words.",
    style: "Full",
    grapes: ["Merlot"],
    tasting: "Plum.",
    serving: null,
    decantMinutes: 30,
    pairings: ["Lamb"],
    aging: "A decade.",
    value: { lowCents: 4000, highCents: 6000, currency: "EUR", basis: "x" },
    confidence: "medium",
  });
  it("an older profile reads with the new parts empty", () => {
    expect(stored).toMatchObject({ version: 1, structure: null, flavors: [], pairingKinds: [] });
  });
  it("a new run only fills in what was missing, and never rewrites what was there", () => {
    const fresh = checkInsight({ ...raw, summary: "Different words.", decant_minutes: 90 }, 2015)!;
    const merged = mergeInsight(stored, fresh);
    expect(merged.summary).toBe("The first words.");
    expect(merged.grapes).toEqual(["Merlot"]);
    expect(merged.decantMinutes).toBe(30);
    expect(merged.value).toEqual(stored.value);
    expect(merged.structure).toEqual(fresh.structure);
    expect(merged.flavors).toEqual(fresh.flavors);
    expect(merged.drinkWindow).toEqual({ from: 2020, until: 2035 });
    expect(merged.version).toBe(PROFILE_VERSION);
  });
});

describe("what a profile rests on (no invented facts)", () => {
  const page = "https://www.producer.example/wines/nemm-rosso?utm_source=openai";
  const exact: RawInsight = {
    ...raw,
    confidence: "high",
    evidence: "exact_wine",
    sources: [
      { name: "Producer", url: "https://producer.example/wines/nemm-rosso/" },
      { name: "Never opened", url: "https://made-up.example/nemm" },
    ],
  };
  it("exact-wine facts need a page the search really opened; only that page is kept", () => {
    const out = checkInsight(exact, 2023, [page])!;
    expect(out).toMatchObject({ evidence: "exact_wine", confidence: "high" });
    expect(out.sources).toEqual([
      { name: "Producer", url: "https://producer.example/wines/nemm-rosso/" },
    ]);
  });
  it("without such a page it is producer knowledge at best, never 'high'", () => {
    expect(checkInsight(exact, 2023, [])).toMatchObject({
      evidence: "producer",
      confidence: "medium",
      sources: [],
    });
    // Same site, other page: not the page it claims.
    expect(checkInsight(exact, 2023, ["https://producer.example/other"])!.evidence).toBe(
      "producer",
    );
  });
  it("a style estimate names no grapes and no precise alcohol, and stays low", () => {
    const out = checkInsight({ ...raw, confidence: "high", evidence: "style_estimate" }, 2023)!;
    expect(out).toMatchObject({ grapes: [], abvPercent: null, confidence: "low" });
    expect(out.summary).toBe("A ripe Bordeaux.");
    // An appellation's own rules may name the grapes.
    expect(checkInsight({ ...raw, evidence: "appellation_rules" })!.grapes).toEqual([
      "Merlot",
      "Cabernet Franc",
    ]);
  });
});

describe("asking again for an older profile", () => {
  const base = {
    summary: "Veneto red; the exact grapes are unknown.",
    style: "",
    grapes: [],
    tasting: "",
    serving: null,
    decantMinutes: null,
    pairings: [],
    aging: "",
  };
  it("an older profile that was not sure of itself is written again, once", () => {
    for (const confidence of ["low", "medium"] as const)
      expect(profileUpgrade(InsightOutputSchema.parse({ ...base, version: 5, confidence }))).toBe(
        "replace",
      );
    // Researched (the search ran), even if it found nothing about this exact wine: final.
    const rewritten = checkInsight(
      { ...raw, confidence: "low", evidence: "style_estimate" },
      2023,
      ["https://some.example/page"],
      true,
    )!;
    expect(rewritten.researched).toBe(true);
    expect(profileUpgrade(rewritten, "2026-01-01T00:00:00Z", new Date("2026-06-01"))).toBe("none");
  });
  it("written without its search, a profile may try the research again, at most once a day", () => {
    const unresearched = checkInsight(raw, 2023)!;
    expect(unresearched.researched).toBe(false);
    const at = "2026-06-01T00:00:00Z";
    expect(profileUpgrade(unresearched, at, new Date("2026-06-01T12:00:00Z"))).toBe("none");
    expect(profileUpgrade(unresearched, at, new Date("2026-06-02T00:00:00Z"))).toBe("research");
  });
  it("a sure profile is kept as written; a very old one only gains its missing parts", () => {
    expect(
      profileUpgrade(InsightOutputSchema.parse({ ...base, version: 5, confidence: "high" })),
    ).toBe("none");
    expect(
      profileUpgrade(InsightOutputSchema.parse({ ...base, version: 3, confidence: "high" })),
    ).toBe("fill");
  });
  it("offers to ask again only when that would change something", () => {
    const at = (over: Record<string, unknown>) => ({
      insight: {
        output: InsightOutputSchema.parse({ ...base, ...over }),
        model: "m",
        generatedAt: "2026-06-01T00:00:00Z",
      },
    });
    const later = new Date("2026-06-03T00:00:00Z");
    expect(profileAction({ insight: null }, later)).toBeNull();
    expect(profileAction(at({ version: 3, confidence: "high" }), later)).toBe("complete");
    expect(profileAction(at({ version: 5, confidence: "low" }), later)).toBe("refresh");
    const current = { version: PROFILE_VERSION, confidence: "high" };
    expect(profileAction(at({ ...current, researched: false }), later)).toBe("research");
    expect(profileAction(at({ ...current, researched: true }), later)).toBeNull();
  });
});

describe("what a bottle is worth, with sources", () => {
  const consulted = [
    "https://www.shop.example/p/margaux-2015?utm_source=openai",
    "https://auction.example/lot/1",
    "https://cave.example/margaux-2015",
  ];
  const offer = (over: Partial<RawValuation["sources"][number]> = {}) => ({
    name: "Shop",
    url: "https://shop.example/p/margaux-2015?utm_source=openai#x",
    price: 169,
    vintage: 2015,
    bottle_ml: 750,
    same_wine: true,
    ...over,
  });
  const found: RawValuation = {
    basis: "  Shops \n in France. ",
    sources: [
      offer(),
      offer({ name: "Cave", url: "https://cave.example/margaux-2015/", price: 189 }),
      offer({ name: "Made up", url: "https://elsewhere.example/p", price: 99 }),
      offer({ name: "Plain http", url: "http://auction.example/lot/1", price: 50 }),
    ],
  };
  /** An answer with these pages that gives no value. */
  const miss = (sources: RawValuation["sources"]) => {
    const { valuation, ...rest } = checkValuation({ ...found, sources }, "EUR", consulted, 2015);
    expect(valuation).toBeNull();
    return rest;
  };
  it("the range rests only on fitting pages the search really opened, from their own prices", () => {
    const { valuation, ...rest } = checkValuation(found, "EUR", consulted, 2015);
    const v = valuation!;
    expect(rest).toEqual({ otherVintages: null, reason: null });
    expect(v).toEqual({
      lowCents: 16900,
      highCents: 18900,
      currency: "EUR",
      basis: "Shops in France.",
      sources: [
        { name: "Shop", url: "https://shop.example/p/margaux-2015" },
        { name: "Cave", url: "https://cave.example/margaux-2015/" },
      ],
    });
    expect(valuationKind(v)).toBe("market");
  });
  it("same site is not the same page", () => {
    const other = offer({ url: "https://shop.example/p/margaux-2016" });
    expect(miss([other])).toEqual({ reason: "not_opened", otherVintages: null });
    expect(samePageKey("https://WWW.Shop.example/p/x/?b=2&a=1&gclid=z#top")).toBe(
      "shop.example/p/x?a=1&b=2",
    );
  });
  it("another vintage, another size, another cuvée or no price does not count, and says which it was", () => {
    const cases: Array<[Partial<RawValuation["sources"][number]>, PriceMissReason]> = [
      [{ vintage: 2016 }, "other_vintage"],
      [{ vintage: null }, "vintage_not_stated"],
      [{ bottle_ml: 1500 }, "other_size"],
      [{ bottle_ml: 375 }, "other_size"],
      [{ same_wine: false }, "other_wine"],
      [{ price: null }, "no_price"],
      [{ price: 0 }, "no_price"],
    ];
    for (const [over, reason] of cases) expect(miss([offer(over)]).reason).toBe(reason);
    expect(miss([]).reason).toBe("no_source");
    // The check after which nothing was left, not the first page's own problem.
    expect(miss([offer({ same_wine: false }), offer({ bottle_ml: 1500 })]).reason).toBe(
      "other_size",
    );
  });
  it("a page that does not state the size counts, and says so; another known size beside it never does", () => {
    const { valuation } = checkValuation(
      {
        ...found,
        sources: [
          offer({ bottle_ml: null }),
          offer({ name: "Cave", url: "https://cave.example/margaux-2015", price: 189 }),
          offer({ name: "Lot", url: "https://auction.example/lot/1", price: 380, bottle_ml: 1500 }),
        ],
      },
      "EUR",
      consulted,
      2015,
    );
    expect(valuation).toMatchObject({ lowCents: 16900, highCents: 18900 });
    expect(valuation!.sources).toEqual([
      { name: "Shop", url: "https://shop.example/p/margaux-2015", sizeUnknown: true },
      { name: "Cave", url: "https://cave.example/margaux-2015" },
    ]);
  });
  it("a price without a size counts only near those for 75 cl; a case or a half bottle is never averaged in", () => {
    const at = ["a", "b", "c", "d"].map((x) => `https://${x}.example/w`);
    const pages = (prices: Array<[number, number | null]>) =>
      checkValuation(
        {
          ...found,
          sources: prices.map(([price, bottle_ml], i) => offer({ url: at[i]!, price, bottle_ml })),
        },
        "EUR",
        at,
        2015,
      );
    const range = (prices: Array<[number, number | null]>) => {
      const v = pages(prices).valuation;
      return v && [v.lowCents / 100, v.highCents / 100, v.sources.length];
    };
    // 25% around the middle one of the stated prices: 30 to 50
    expect(
      range([
        [40, 750],
        [50, null],
        [30, null],
      ]),
    ).toEqual([30, 50, 3]);
    expect(
      range([
        [40, 750],
        [51, null],
        [29, null],
      ]),
    ).toEqual([40, 40, 1]);
    // a half bottle and a case of six beside it
    expect(
      range([
        [36, 750],
        [44, 750],
        [22, null],
        [240, null],
      ]),
    ).toEqual([36, 44, 2]);
    // none states a size: all of them agree, the lowest at least 0.8 of the highest, or there is no price
    expect(
      range([
        [40, null],
        [42, null],
        [50, null],
      ]),
    ).toEqual([40, 50, 3]);
    for (const apart of [
      [40, 51],
      [60, 100],
      [60, 60, 100],
      [40, 42, 240],
    ])
      expect(pages(apart.map((price) => [price, null])), apart.join()).toMatchObject({
        valuation: null,
        reason: "price_spread",
      });
    // one page alone may be any size: it counts, and is said at the amount
    const alone = { ...pages([[240, null]]).valuation!, valuedAt: "2026-12-24T00:00:00Z" };
    expect(valueSizeUnsure({ myValueCents: null, valuation: alone })).toBe(true);
    expect(valueSizeUnsure({ myValueCents: 100, valuation: alone })).toBe(false);
    const mixed = pages([
      [40, 750],
      [42, null],
    ]).valuation!;
    expect(
      valueSizeUnsure({ myValueCents: null, valuation: { ...mixed, valuedAt: alone.valuedAt } }),
    ).toBe(false);
  });
  it("a price without tax or per case does not count; an auction's and a converted one say so", () => {
    for (const kind of ["ex_tax", "per_case"] as const)
      expect(miss([offer({ kind })])).toEqual({ reason: "no_price", otherVintages: null });
    const { valuation } = checkValuation(
      { ...found, sources: [offer({ kind: "auction", converted: true })] },
      "EUR",
      consulted,
      2015,
    );
    const [source] = valuation!.sources;
    expect(source).toMatchObject({ auction: true, converted: true });
    expect(sourceNotes(source!)).toEqual(["valueAuctionNote", "valueConverted"]);
  });
  it("in US and Canadian dollars a shelf price is without sales tax: it counts, and says so", () => {
    const at = (currency: string, over: object) =>
      checkValuation({ ...found, sources: [offer(over)] }, currency, consulted, 2015);
    for (const currency of ["USD", "CAD"]) {
      const [source] = at(currency, { kind: "ex_tax" }).valuation!.sources;
      expect(source).toMatchObject({ exTax: true });
      expect(sourceNotes(source!)).toEqual(["valueExTax"]);
      // from another currency it is a price in bond or for the trade
      expect(at(currency, { kind: "ex_tax", converted: true }).reason).toBe("no_price");
      expect(at(currency, { kind: "per_case" }).reason).toBe("no_price");
    }
    expect(at("GBP", { kind: "ex_tax" }).reason).toBe("no_price");
  });
  it("other vintages are an indication with their years and pages, only when the own vintage has no price", () => {
    const others = [
      offer({ vintage: 2018, price: 20 }),
      offer({ name: "Cave", url: "https://cave.example/margaux-2015", vintage: 2020, price: 16 }),
      offer({ name: "Lot", url: "https://auction.example/lot/1", vintage: 2019, price: 18 }),
      offer({ name: "Made up", url: "https://elsewhere.example/p", vintage: 1990, price: 90 }),
    ];
    expect(miss(others)).toEqual({
      reason: "other_vintage",
      otherVintages: {
        cents: 1800,
        currency: "EUR",
        fromYear: 2018,
        toYear: 2020,
        sources: [
          { name: "Shop", url: "https://shop.example/p/margaux-2015" },
          { name: "Cave", url: "https://cave.example/margaux-2015" },
          { name: "Lot", url: "https://auction.example/lot/1" },
        ],
      },
    });
    expect(miss(others.slice(0, 2)).otherVintages?.cents).toBe(1800);
    const both = checkValuation(
      { ...found, sources: [offer({ vintage: 2018, price: 20 }), offer()] },
      "EUR",
      consulted,
      2015,
    );
    expect(both).toMatchObject({ valuation: { lowCents: 16900 }, otherVintages: null });
    // prices that cannot be one wine's say nothing
    expect(
      miss([offer({ vintage: 2018, price: 5 }), { ...others[1]!, price: 500 }]).otherVintages,
    ).toBeNull();
  });
  it("without a vintage only a page that names none counts; pages of a year are an indication", () => {
    const at = (vintage: number | null) =>
      checkValuation({ ...found, sources: [offer({ vintage })] }, "EUR", consulted, null);
    expect(at(null).valuation).toMatchObject({ lowCents: 16900 });
    expect(at(2019)).toMatchObject({ valuation: null, otherVintages: { fromYear: 2019 } });
  });
  it("good pages count whatever range of its own the model gives, or none", () => {
    for (const range of [{}, { low: null, high: null }, { low: 1, high: 2 }])
      expect(
        checkValuation(RawValuationSchema.parse({ ...found, ...range }), "EUR", consulted, 2015)
          .valuation,
      ).toMatchObject({ lowCents: 16900, highCents: 18900 });
  });
  it("one shop is kept, honestly as one shop's asking price", () => {
    const v = checkValuation({ ...found, sources: [offer()] }, "EUR", consulted, 2015).valuation!;
    expect(v).toMatchObject({ lowCents: 16900, highCents: 16900 });
    expect(valuationKind(v)).toBe("single_offer");
  });
  it("no real source or no price found, no value; nor an absurd spread", () => {
    expect(checkValuation(found, "EUR", [], 2015)).toMatchObject({
      valuation: null,
      reason: "not_opened",
    });
    const spread = [
      offer({ price: 10 }),
      offer({ url: "https://cave.example/margaux-2015", price: 500 }),
    ];
    expect(miss(spread)).toEqual({ reason: "price_spread", otherVintages: null });
  });
  it("can be looked up again a month after the last time", () => {
    const now = new Date("2026-10-18T12:00:00Z");
    expect(nextValuationAt(null, now)).toBeNull();
    expect(nextValuationAt("2026-10-01T12:00:00Z", now)).toBe("2026-11-02T00:00:00.000Z");
    expect(nextValuationAt("2026-09-01T12:00:00Z", now)).toBeNull();
  });
  it("names the years of other vintages, and their price in whole units", () => {
    expect(formatRoughMoney(1_849, "EUR", "en")).toBe("€18");
    expect(formatRoughMoney(1_849, "?", "en")).toBe("18");
    expect(yearsText({ fromYear: 2018, toYear: 2020 })).toBe("2018–2020");
    expect(yearsText({ fromYear: 2019, toYear: 2019 })).toBe("2019");
  });
  it("two weeks after a lookup that found nothing; the later of the two waits counts", () => {
    const now = new Date("2026-10-18T12:00:00Z");
    expect(nextValuationAt(null, now, "2026-10-10T12:00:00Z")).toBe("2026-10-26T00:00:00.000Z");
    expect(nextValuationAt(null, now, "2026-10-04T12:00:00Z")).toBeNull();
    expect(nextValuationAt("2026-09-01T12:00:00Z", now, "2026-10-10T12:00:00Z")).toBe(
      "2026-10-26T00:00:00.000Z",
    );
    expect(nextValuationAt("2026-10-01T12:00:00Z", now, "2026-08-01T12:00:00Z")).toBe(
      "2026-11-02T00:00:00.000Z",
    );
  });
  it("neither wait is a second shorter than it says, so nothing is paid for early", () => {
    const value = (now: string) => nextValuationAt("2026-10-01T12:00:00Z", new Date(now));
    expect(value("2026-10-31T11:59:59Z")).not.toBeNull();
    expect(value("2026-10-31T12:00:00Z")).toBeNull();
    const miss = (now: string) => nextValuationAt(null, new Date(now), "2026-10-10T12:00:00Z");
    expect(miss("2026-10-24T11:59:59Z")).not.toBeNull();
    expect(miss("2026-10-24T12:00:00Z")).toBeNull();
  });
  it("on the day it names everybody may: it begins nowhere before the wait is over", () => {
    const hour = 3_600_000;
    for (let h = 0; h < 48; h++) {
      const at = Date.parse("2026-10-01T00:00:00Z") + h * hour;
      const over = at + 30 * 24 * hour;
      const day = nextValuationAt(new Date(at).toISOString(), new Date(over - 1))!;
      // the first place where a day begins is 14 hours ahead of UTC
      const dawn = Date.parse(day) - 14 * hour;
      expect(dawn).toBeGreaterThanOrEqual(over);
      expect(dawn).toBeLessThan(over + 24 * hour);
    }
  });
});

describe("current value", () => {
  const legacy = InsightOutputSchema.parse({
    summary: "x",
    style: "",
    grapes: [],
    tasting: "",
    serving: null,
    decantMinutes: null,
    pairings: [],
    aging: "",
    value: { lowCents: 4000, highCents: 6000, currency: "EUR", basis: "" },
    confidence: "low",
  });
  const view = { insight: { output: legacy, model: "m", generatedAt: "x" } };
  const valuation = {
    lowCents: 8000,
    highCents: 10000,
    currency: "EUR",
    basis: "",
    sources: [],
    valuedAt: "2026-10-01",
  };
  it("prefers your own number, else the latest sourced value, else an old estimate, else nothing", () => {
    expect(currentValueCents({ ...view, myValueCents: 7000, valuation })).toBe(7000);
    expect(currentValueCents({ ...view, myValueCents: null, valuation })).toBe(9000);
    expect(currentValueCents({ ...view, myValueCents: null })).toBe(5000);
    expect(currentValueCents({ insight: null, myValueCents: null })).toBeNull();
    expect(currentValueCents({ insight: null, myValueCents: 0 })).toBe(0);
  });

  const page = (over: Partial<VintageInsightView>): VintageInsightView => ({
    ready: true,
    insight: null,
    myValueCents: null,
    currency: "EUR",
    valuationsReady: true,
    valuation: null,
    valueHistory: [],
    nextValuationAt: null,
    ...over,
  });
  const from = (hosts: string[], over: Partial<Valuation> = {}): Valuation => ({
    ...valuation,
    sources: hosts.map((host) => ({
      name: host,
      url: `https://${host}/p/wine-2015`,
    })),
    ...over,
  });
  const miss: PriceMiss = {
    lookedUpAt: "2026-10-01",
    otherVintages: {
      cents: 1800,
      currency: "EUR",
      fromYear: 2018,
      toYear: 2020,
      sources: [{ name: "S", url: "https://one.example/p" }],
    },
  };
  it("says what the value rests on, in the same order of trust, and words it", () => {
    const market = from(["one.example", "two.example"]);
    const shop = from(["one.example"]);
    const range = { lowCents: 8000, highCents: 10000 };
    const cases: Array<[VintageInsightView, ReturnType<typeof valueBasisOf>, unknown]> = [
      [page({ ...view, valuation: market, myValueCents: 0 }), "own", { key: "valueMine" }],
      [page({ ...view, valuation: market }), "market", { key: "valueRangeSourced", ...range }],
      [page({ valuation: shop }), "offer", { key: "valueSingleShop", ...range }],
      [
        page({ valuation: { ...shop, highCents: 8000 } }),
        "offer",
        { key: "valueSingleOffer", priceCents: 8000 },
      ],
      [
        page({
          valuation: {
            ...market,
            sources: market.sources.map((s) => ({ ...s, auction: true as const })),
          },
        }),
        "auction",
        { key: "valueAuctionRange", ...range },
      ],
      [page(view), "ai", { key: "valueRange", lowCents: 4000, highCents: 6000 }],
      [page({}), null, null],
      // what other vintages cost is never this one's value
      [page({ priceMiss: miss }), null, null],
    ];
    expect(currentValueCents(page({ priceMiss: miss }))).toBeNull();
    for (const [shown, basis, words] of cases) {
      expect(valueBasisOf(shown)).toBe(basis);
      expect(valueWordsOf(shown)).toEqual(words);
    }
  });
  it("starts the form with your own value, as the language writes it", () => {
    expect(myValueText(null, "nl")).toBe("");
    expect(myValueText(2450, "nl")).toBe("24,50");
    expect(myValueText(2450, "en")).toBe("24.50");
    expect(myValueText(0, "en")).toBe("0.00");
  });
});
