import {
  buildStats,
  buildTasteProfile,
  decadeOf,
  NO_PREFERENCES,
  ratingInsights,
  STAGE_ORDER,
  TASTE_SCALES,
  type JournalEntry,
  type CellarItem,
  type StatsBottle,
  type TasteTasting,
} from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import {
  basisOfTotal,
  bottlesWord,
  countryLabel,
  decadeLabel,
  gainPercent,
  monthAndYear,
  moneyWords,
  percentOf,
  regionLabel,
  shortMonth,
} from "../insights/copy";
import type { Translate } from "../places/copy";
import {
  contrastText,
  discoveryText,
  meanSpoken,
  meanText,
  starsSpoken,
  tastingOf,
  wineTitle,
} from "../ratings/copy";
import { exampleTitle, gaugeSpoken, heroLine, tastedLine, typeSummary } from "../taste/copy";
import { faded, mix } from "./mix";

/** The real catalogue, failing on any missing or broken message, as the phone would show it. */
function translator(locale: Locale): Translate {
  const t = createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  });
  return t as unknown as Translate;
}
const en = translator("en");
const nl = translator("nl");

let n = 0;
const tasting = (over: Partial<TasteTasting> = {}): TasteTasting => {
  n += 1;
  return {
    wineId: `w${n}`,
    vintageId: `v${n}`,
    producer: `Producer ${n}`,
    wineName: `Wine ${n}`,
    year: 2019,
    type: "red",
    region: "Bourgogne",
    appellation: null,
    score: 9,
    grapes: [],
    structure: null,
    ...over,
  };
};
const some = (count: number, over: Partial<TasteTasting>) =>
  Array.from({ length: count }, () => tasting(over));

describe("my ratings' words", () => {
  it("names the wine and its stars, or says there are none", () => {
    expect(wineTitle({ producer: "Fictif", wineName: "Alpha", year: null })).toBe(
      "Fictif Alpha NV",
    );
    expect(starsSpoken(en, 7)).toBe("Rated 3.5 out of 5");
    expect(starsSpoken(nl, null)).toBe("Geen sterren");
    expect(starsSpoken(nl, 8.4)).toContain("4,2");
    expect(starsSpoken(en, 8)).toContain("4.0");
  });

  it("says how many wines are behind a mean", () => {
    expect(meanText(en, 4, 1)).toBe("4.0 ★ · 1 wine");
    expect(meanSpoken(en, 4.4, 3)).toBe("Rated 4.4 out of 5, 3 wines");
  });

  it("tells the contrast and the discovery in both languages, and nothing without them", () => {
    const profile = buildTasteProfile(
      [
        ...some(9, { region: "Bordeaux", score: 5 }),
        ...some(3, { region: "Loire", score: 10, type: "white" }),
      ],
      NO_PREFERENCES,
    );
    const insights = ratingInsights(profile, []);
    expect(contrastText(en, insights)).toMatch(/Bordeaux.*Loire/);
    expect(contrastText(nl, insights)).toMatch(/Bordeaux.*Loire/);
    expect(discoveryText(en, insights)).toMatch(/25%/);
    expect(discoveryText(nl, insights)).toMatch(/25%/);
    const none = ratingInsights(buildTasteProfile([], NO_PREFERENCES), []);
    expect([contrastText(en, none), discoveryText(en, none)]).toEqual([null, null]);
  });

  it("opens the rating sheet with what the entry says", () => {
    const entry: JournalEntry = {
      tastingId: "t1",
      vintageId: "v1",
      wineId: "w1",
      bottleId: "b1",
      editable: true,
      wineAvailable: true,
      producer: "Fictif",
      wineName: "Alpha",
      year: 2019,
      type: "red",
      image: null,
      score: 8,
      descriptors: ["fruity"],
      note: "Lovely",
      tastedAt: "2026-12-02T20:00:00Z",
    };
    expect(tastingOf(entry, "user-a")).toMatchObject({
      bottleId: "b1",
      score: 8,
      descriptors: ["fruity"],
      note: "Lovely",
      mine: true,
    });
  });
});

describe("the taste profile's words", () => {
  it("has a gauge sentence for every scale and value, set or not", () => {
    for (const t of [en, nl])
      for (const scale of TASTE_SCALES) {
        for (const value of [1, 2, 3, 4, 5])
          expect(gaugeSpoken(t, scale, value, { value: 3.5, wines: 4 })).toContain("3.5");
        expect(gaugeSpoken(t, scale, null, null)).toContain(t("taste.gauge.mineUnset"));
      }
    expect(gaugeSpoken(en, "body", 4, null)).toBe(
      "Body. Your setting: 4 of 5, Full. No trend yet: not enough highly rated wines with a reliable profile",
    );
  });

  it("says how far along the profile is", () => {
    const of = (count: number) => buildTasteProfile(some(count, {}), NO_PREFERENCES);
    expect(heroLine(en, of(0))).toBe("Rate the bottles you open and your profile fills in here.");
    expect(heroLine(en, of(1))).toBe("Rate 2 more wines to start seeing favourites.");
    expect(heroLine(en, of(3))).toBe("Built from 3 tastings.");
    expect(typeSummary(en, of(3).overview)).toBe("3 wines tasted, 3 rated · average 4.5★");
    expect(tastedLine(en, 1, null)).toBe("1 wine");
    const wine = { producer: "P", wineName: "W", year: null, score: 8, available: false };
    expect(exampleTitle({ vintageId: "v", ...wine })).toBe("P W NV");
  });
});

describe("Insights' words", () => {
  const bottle = (over: Partial<StatsBottle> = {}): StatsBottle => ({
    vintageId: "v1",
    wineId: "w1",
    producer: "Fictif",
    wineName: "Alpha",
    type: "red",
    year: 2019,
    region: "Bourgogne",
    appellation: null,
    countryCode: "FR",
    priceCents: 2000,
    ...over,
  });
  const stats = (bottles: StatsBottle[], values: { vintageId: string; valueCents: number }[]) =>
    buildStats({
      bottles,
      opened: [],
      scores: [],
      values,
      currency: "EUR",
      now: new Date("2026-12-22T18:00:00Z"),
    });

  it("compares worth with what was paid only over the same bottles", () => {
    const same = moneyWords(en, stats([bottle()], [{ vintageId: "v1", valueCents: 2500 }]), "en");
    expect(same).toMatchObject({
      worth: "€25",
      spent: "€20",
      gain: "+25%",
      tone: "ok",
      comparable: true,
      note: "€5 more than paid (1 bottle)",
    });
    const less = moneyWords(en, stats([bottle()], [{ vintageId: "v1", valueCents: 1500 }]), "en");
    expect(less).toMatchObject({ gain: "−25%", tone: "danger" });
    const part = moneyWords(
      nl,
      stats([bottle(), bottle({ vintageId: "v2" })], [{ vintageId: "v1", valueCents: 2500 }]),
      "nl",
    );
    expect(part).toMatchObject({
      gain: null,
      comparable: false,
      leftOut: ["Zonder 1 fles waarvan de waarde niet bekend is."],
    });
    expect(same.leftOut).toEqual([]);
    expect(moneyWords(en, stats([bottle()], []), "en")).toMatchObject({
      worth: null,
      tone: "ink2",
      note: "No value known yet",
    });
  });

  it("counts one bottle as one", () => {
    expect([0, 1, 2].map((count) => bottlesWord(en, count))).toEqual([
      "bottles",
      "bottle",
      "bottles",
    ]);
    expect([1, 2].map((count) => bottlesWord(nl, count))).toEqual(["fles", "flessen"]);
  });

  it("writes the gain's sign itself, and none for nothing", () => {
    expect(gainPercent(0.1234, "en")).toBe("+12.3%");
    expect(gainPercent(-0.05, "en")).toBe("−5%");
    expect(gainPercent(0, "en")).toBe("0%");
  });

  it("names countries, regions, decades and months, also the ones not known", () => {
    expect(countryLabel(en, "FR", "en")).toBe("France");
    expect(countryLabel(en, "unknown", "en")).toBe("Not known");
    expect(regionLabel("Bourgogne|FR", "en")).toMatch(/Bourgogne.*France/);
    expect(regionLabel("Bourgogne", "en")).toBe("Bourgogne");
    for (const t of [en, nl]) {
      expect(decadeLabel(t, "2010s")).toBe("2010s");
      for (const phase of STAGE_ORDER) expect(t(`drink.phase.${phase}`)).not.toBe("");
    }
    expect([decadeLabel(en, "nv"), decadeLabel(nl, "nv")]).toEqual([
      "Non-vintage",
      "Zonder jaargang",
    ]);
    // The oldest bucket of the statistics is everything before 1960, not the cellar filter's "before 2000".
    expect(decadeOf(1959)).toBe("older");
    expect(decadeOf(1960)).toBe("1960s");
    expect(decadeLabel(en, decadeOf(1959))).toBe("Before 1960");
    expect(decadeLabel(nl, decadeOf(1959))).toBe("Vóór 1960");
    expect(shortMonth("2026-10", "en")).toBe("Oct");
    expect(monthAndYear("2026-10", "en")).toBe("Oct 26");
    expect([percentOf(1, 3), percentOf(0, 0)]).toEqual(["33%", "0%"]);
  });
});

describe("whose values Insights' total is made of", () => {
  const item = (cents: number, counted: number, own = false) =>
    ({
      count: counted,
      worth: { cents, counted, unknown: 0, otherCurrency: 0, ...(own ? { own } : {}) },
    }) as unknown as CellarItem;
  const cellar = [item(6000, 2, true), item(4000, 3)];

  it("is said when the cellar's answer is about the very same bottles and worth", () => {
    expect(basisOfTotal({ worthCents: 10000, valuedCount: 5 }, cellar)).toEqual({
      own: 2,
      estimated: 3,
    });
  });

  it("is left out when the two answers are of different moments, or one is not there", () => {
    // a bottle was added, or a value changed, between them
    expect(basisOfTotal({ worthCents: 12000, valuedCount: 6 }, cellar)).toBeNull();
    expect(basisOfTotal({ worthCents: 10500, valuedCount: 5 }, cellar)).toBeNull();
    expect(basisOfTotal({ worthCents: 10000, valuedCount: 4 }, cellar)).toBeNull();
    expect(basisOfTotal({ worthCents: 10000, valuedCount: 5 }, null)).toBeNull();
    expect(basisOfTotal({ worthCents: null, valuedCount: 0 }, [])).toBeNull();
  });
});

describe("the charts' colours", () => {
  it("mixes two colours by share, and fades one", () => {
    expect(mix("#000000", "#ffffff", 1)).toBe("#000000");
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(faded("#6e1f32", 0.4)).toBe("#6e1f3266");
  });
});
