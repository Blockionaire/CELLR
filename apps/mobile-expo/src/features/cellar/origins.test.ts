import type { WineSourcesData } from "@cellr/domain";
import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import { LOCALES } from "../../i18n/locale";
import { bottle, detail } from "./fixtures";
import { extrasLine, joinWords, sourcesOf } from "./origins";

const words = (locale: (typeof LOCALES)[number]) =>
  createTranslator({
    locale,
    messages: catalog[locale],
    namespace: "bottleExtras",
    onError: (error) => {
      throw error;
    },
  }) as unknown as (key: string, values?: Record<string, string>) => string;
const day = (iso: string) => `<${iso}>`;
const NONE = { acquiredHow: null, giftFrom: null, occasionTitle: null, occasionOn: null };

describe("the line under a bottle", () => {
  it("says a gift and what it is kept for, as the web does", () => {
    const t = words("en");
    expect(
      extrasLine(
        {
          acquiredHow: "gift",
          giftFrom: "Someone",
          occasionTitle: "New Year",
          occasionOn: "2026-12-31",
        },
        t,
        day,
      ),
    ).toBe("A gift from Someone · Kept for New Year · <2026-12-31>");
    expect(extrasLine({ ...NONE, acquiredHow: "gift" }, t, day)).toBe("A gift");
    expect(extrasLine({ ...NONE, acquiredHow: "bought", occasionTitle: "Dinner" }, t, day)).toBe(
      "Bought · Kept for Dinner",
    );
  });

  it("is absent when nothing is known, and exists in Dutch", () => {
    expect(extrasLine(undefined, words("en"), day)).toBeNull();
    expect(extrasLine(NONE, words("en"), day)).toBeNull();
    expect(extrasLine({ ...NONE, acquiredHow: "bought" }, words("nl"), day)).toBeTruthy();
  });
});

describe("a list in words", () => {
  it("reads as Intl.ListFormat writes it, which the iPhone's engine does not have", () => {
    for (const locale of LOCALES)
      for (const list of [[], ["a"], ["a", "b"], ["a", "b", "c"]])
        expect(joinWords(list, locale)).toBe(
          new Intl.ListFormat(locale, { type: "conjunction" }).format(list),
        );
  });
});

describe("where the page's facts come from", () => {
  const data: WineSourcesData = { catalog: false, catalogSources: [], external: [] };

  it("counts what the household recorded, and says the wine is its own", () => {
    const view = sourcesOf(
      detail({
        bottles: [bottle({ priceCents: 1200 }), bottle({ id: "b-2" })],
        image: { id: "image-1", blurColor: null, width: null, height: null },
      }),
      data,
      undefined,
    );
    expect(view.identity.origin).toBe("user_provided");
    expect(view.yours).toEqual([
      { kind: "bottles", count: 2 },
      { kind: "prices", count: 1 },
      { kind: "photos", count: 1 },
    ]);
    expect(view.ai).toEqual([]);
  });

  it("names a stored value of the household's own", () => {
    const view = sourcesOf(detail(), data, {
      ready: true,
      insight: null,
      myValueCents: 2500,
      currency: "EUR",
      valuationsReady: true,
      valuation: null,
      valueHistory: [],
      nextValuationAt: null,
    });
    expect(view.yours).toEqual([{ kind: "own_value", count: 1 }]);
  });
});
