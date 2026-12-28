import type { Valuation, ValuationSource, VintageInsightView } from "@cellr/domain";
import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import { slimWine, type SavedWine } from "../../offline/copy-format";
import type { Translate } from "../places/copy";
import { lookedUpOn, trustWords, valueTrust, worthSource } from "./value-trust";

const words = (locale: "en" | "nl") =>
  createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error) => {
      throw error;
    },
  }) as unknown as Translate;
const en = words("en");
const at = { locale: "en", now: Date.parse("2026-12-28T12:00:00Z") };

const site = (n: number, over: Partial<ValuationSource> = {}): ValuationSource => ({
  name: `Shop ${n}`,
  url: `https://shop-${n}.example/wine`,
  ...over,
});
const looked = (sources: ValuationSource[], over: Partial<Valuation> = {}): Valuation => ({
  lowCents: 2000,
  highCents: 2600,
  currency: "EUR",
  basis: "",
  sources,
  valuedAt: "2026-12-03T10:00:00Z",
  ...over,
});
const view = (over: Partial<VintageInsightView> = {}): VintageInsightView => ({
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
const profile = {
  output: { value: { lowCents: 1000, highCents: 1500, currency: "EUR", basis: "" }, sources: [] },
  model: "m",
  generatedAt: "2026-02-01T10:00:00Z",
} as unknown as VintageInsightView["insight"];

describe("how sure a value is", () => {
  it("rests on how many separate sites there are, how far apart, and what kind of prices", () => {
    const of = (sources: ValuationSource[], over = {}) =>
      valueTrust(view({ valuation: looked(sources, over) }));
    expect(of([site(1), site(2), site(3)])).toBe("fair");
    expect(of([site(1), site(2)])).toBe("few");
    expect(of([site(1), site(2), site(3)], { highCents: 3001 })).toBe("wide");
    expect(of([site(1), site(1, { url: "https://www.shop-1.example/other" })])).toBe("one");
    expect(of([site(1, { auction: true }), site(2, { auction: true })])).toBe("auction");
    expect(of([1, 2, 3].map((n) => site(n, { sizeUnknown: true })))).toBe("size");
    expect(of([])).toBe("guess");
    expect(valueTrust(view({ insight: profile }))).toBe("guess");
  });

  it("says nothing of one's own value, and nothing where there is none", () => {
    const own = view({ myValueCents: 3000, valuation: looked([site(1)]), insight: profile });
    expect(valueTrust(own)).toBeNull();
    expect(lookedUpOn(own)).toBeNull();
    expect(trustWords(en, own, at)).toEqual([]);
    expect(trustWords(en, view(), at)).toEqual([]);
  });

  it("is the same in a saved copy, which leaves the pages out", () => {
    const three = view({ valuation: looked([site(1), site(2), site(3)]) });
    const page = { tastings: [], image: null, backImage: null } as unknown as SavedWine["page"];
    const { insight } = slimWine({ page, insight: three, extras: null } as unknown as SavedWine);
    expect(insight!.valuation!.sources[0]!.name).toBe("");
    expect(valueTrust(insight!)).toBe("fair");
  });

  it("says when a look-up is old, and the day of the AI's profile when there was none", () => {
    const old = view({
      valuation: looked([site(1), site(2)], { valuedAt: "2025-11-01T10:00:00Z" }),
    });
    expect(trustWords(en, old, at)).toEqual([
      "An indication: two websites ask about the same.",
      "This was looked up more than a year ago, so the price may have changed.",
    ]);
    const guess = trustWords(en, view({ insight: profile }), at);
    expect(guess).toHaveLength(2);
    expect(guess[1]).toMatch(/^From the wine's AI profile, last written on .*2026\.$/);
  });

  it("every sentence exists in both languages", () => {
    for (const t of [en, words("nl")])
      for (const key of ["fair", "few", "wide", "one", "auction", "guess", "size", "old"])
        expect(t(`mobile.cellar.trust.${key}`)).not.toBe("");
  });
});

describe("under the worth at the top of a wine's page", () => {
  it("names the kind of price and its day", () => {
    const { valuedAt } = looked([]);
    expect(worthSource(en, { basis: "market", on: valuedAt }, "en")).toMatch(
      /^Estimate from prices found, .*2026$/,
    );
    expect(worthSource(en, { basis: "own", on: null }, "en")).toBe("Your own value");
    expect(worthSource(en, { basis: null, on: null }, "en")).toBeNull();
  });
});
