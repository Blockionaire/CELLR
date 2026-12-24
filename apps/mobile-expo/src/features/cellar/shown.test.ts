import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import { LOCALES } from "../../i18n/locale";
import type { Translate } from "../places/copy";
import { shownWords, worthWords } from "./shown";

const words = (locale: (typeof LOCALES)[number]) =>
  createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error) => {
      throw error;
    },
  }) as unknown as Translate;
const plain = (text: string | null) => text?.replace(/\u00a0/g, " ") ?? null;
const worth = (over = {}) => ({
  cents: 124000,
  counted: 10,
  atPrice: 0,
  unknown: 0,
  otherCurrency: 0,
  ...over,
});
const at = { narrowed: true, currency: "EUR", locale: "en" };

describe("the line above the list", () => {
  it("says the value of what is shown, and how much that is", () => {
    const shown = shownWords(words("en"), { wines: 4, bottles: 10, worth: worth() }, at);
    expect(shown).toEqual({
      title: "Value of this selection",
      amount: "€1,240",
      count: "10 bottles · 4 wines",
      notes: [],
    });
    expect(
      shownWords(words("en"), { wines: 4, bottles: 10, worth: worth() }, { ...at, narrowed: false })
        .title,
    ).toBe("Value of your cellar");
  });

  it("says what the amount rests on and leaves out, in both languages", () => {
    const shown = {
      wines: 4,
      bottles: 14,
      worth: worth({ atPrice: 3, unknown: 1, otherCurrency: 2 }),
    };
    expect(shownWords(words("en"), shown, at).notes).toEqual([
      "3 bottles count at the price paid.",
      "1 bottle without a known value or price not included.",
      "2 bottles in another currency not included.",
    ]);
    const nl = shownWords(words("nl"), shown, { ...at, locale: "nl" });
    expect(plain(nl.amount)).toBe("€ 1.240");
    expect(nl.notes).toEqual([
      "3 flessen tellen mee tegen de aankoopprijs.",
      "1 fles zonder bekende waarde of prijs niet meegeteld.",
      "2 flessen in een andere munt niet meegeteld.",
    ]);
  });

  it("shows no amount, and no notes about one, when nothing is known", () => {
    for (const none of [null, worth({ cents: null, counted: 0, unknown: 10 })])
      expect(shownWords(words("en"), { wines: 4, bottles: 10, worth: none }, at)).toMatchObject({
        amount: null,
        notes: [],
        count: "10 bottles · 4 wines",
      });
  });

  it("writes a wine's own worth while the list is in that order, or that it is not known", () => {
    expect(worthWords(words("en"), 36000, at)).toBe("€360");
    expect(worthWords(words("nl"), null, { ...at, locale: "nl" })).toBe("Waarde onbekend");
    expect(worthWords(words("en"), undefined, at)).toBe("Value not known");
  });
});
