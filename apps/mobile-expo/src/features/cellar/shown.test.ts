import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import { LOCALES } from "../../i18n/locale";
import { basisWords, leftOutWords } from "../insights/copy";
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
  unknown: 0,
  otherCurrency: 0,
  ...over,
});
const at = { narrowed: true, currency: "EUR", locale: "en" };

describe("the line above the list", () => {
  it("says the value of what is shown, and how much that is", () => {
    const shown = shownWords(
      words("en"),
      { wines: 4, bottles: 10, worth: worth(), basis: { own: 0, estimated: 10 } },
      at,
    );
    expect(shown).toEqual({
      title: "Value of this selection",
      amount: "€1,240",
      count: "10 bottles · 4 wines",
      notes: [
        "These are estimates, not amounts someone offered for them. Each wine's page shows where its value comes from.",
      ],
    });
    expect(
      shownWords(
        words("en"),
        { wines: 4, bottles: 10, worth: worth(), basis: null },
        { ...at, narrowed: false },
      ).title,
    ).toBe("Value of your cellar");
  });

  it("names the bottles the amount leaves out, in both languages and in Insights' words", () => {
    const shown = {
      wines: 4,
      bottles: 31,
      worth: worth({ unknown: 20, otherCurrency: 1 }),
      basis: null,
    };
    expect(shownWords(words("en"), shown, at).notes).toEqual([
      "Without 20 bottles whose value is not known.",
      "1 bottle valued in another currency not included.",
    ]);
    expect(leftOutWords(words("en"), { unknown: 0, otherCurrency: 0 })).toEqual([]);
    expect(leftOutWords(words("en"), undefined)).toEqual([]);
    const nl = shownWords(words("nl"), shown, { ...at, locale: "nl" });
    expect(plain(nl.amount)).toBe("€ 1.240");
    expect(nl.notes).toEqual([
      "Zonder 20 flessen waarvan de waarde niet bekend is.",
      "1 fles met een waarde in een andere munt niet meegeteld.",
    ]);
  });

  it("shows no amount, and no notes about one, when nothing is known", () => {
    for (const none of [null, worth({ cents: null, counted: 0, unknown: 10 })])
      expect(
        shownWords(words("en"), { wines: 4, bottles: 10, worth: none, basis: null }, at),
      ).toMatchObject({
        amount: null,
        notes: [],
        count: "10 bottles · 4 wines",
      });
  });

  it("says whose values the amount is made of", () => {
    expect(basisWords(words("en"), { own: 3, estimated: 0 })).toBe("Your own values.");
    expect(basisWords(words("en"), { own: 1, estimated: 4 })).toBe(
      "Your own value for 1 bottle, an estimate for 4. Each wine's page shows where its value comes from.",
    );
    expect(basisWords(words("nl"), { own: 2, estimated: 4 })).toContain("voor 2 flessen");
    expect(basisWords(words("en"), { own: 0, estimated: 0 })).toBeNull();
    expect(basisWords(words("en"), null)).toBeNull();
  });

  it("writes a wine's own worth while the list is in that order, or that it is not known", () => {
    expect(worthWords(words("en"), worth({ cents: 36000 }), at)).toBe("€360, estimate");
    expect(worthWords(words("en"), worth({ cents: 36000, own: true }), at)).toBe(
      "€360, your own value",
    );
    const none = worth({ cents: null, counted: 0, unknown: 2 });
    expect(worthWords(words("nl"), none, { ...at, locale: "nl" })).toBe("Waarde onbekend");
    expect(worthWords(words("en"), undefined, at)).toBe("Value not known");
    // known, only not in the household's currency
    const elsewhere = worth({ cents: null, counted: 0, otherCurrency: 2 });
    expect(worthWords(words("en"), elsewhere, at)).toBe("Value in another currency");
  });
});

/** What the screen does with these words, read from its source: a screen cannot be rendered in these tests. */
describe("the ripeness strip and the line on screen", () => {
  const read = (name: string) => readFileSync(join(__dirname, name), "utf8");
  const screen = read("cellar-screen.tsx");
  const line = read("shown-line.tsx");

  it("are on the list itself, and a change is said once it has settled", () => {
    expect(screen).toContain("<RipenessStrip");
    expect(screen).toContain("<ShownLine words={shown} />");
    // a new search is answered also when it leaves as many wines as the last one
    expect(screen).toContain("`${query} ${JSON.stringify(choice.filters)}`,");
    const announce = readFileSync(join(__dirname, "..", "..", "ui", "announce.ts"), "utf8");
    expect(announce).toContain("}, [message, about]);");
  });

  it("says that long notes are searched by their beginning only when the answer cut them, while searching", () => {
    expect(screen).toContain('cellar.data.notesCut && query.trim() !== "" ? (');
    expect(words("nl")("cellar.notesCut")).toBe(
      "Van lange notities wordt alleen het begin doorzocht.",
    );
  });

  it("falls back to the server's order when an answer says no worth, everywhere at once", () => {
    // the list, the sheet's chip and the count on the filter button all read this one choice
    expect(screen).toContain("const sort = sortFor(all ?? [], chosen.sort);");
    expect(screen).toContain("useMemo<ListChoice>(() => ({ ...chosen, sort }), [chosen, sort])");
  });

  it("roll the amount to its new value, and read as one sentence", () => {
    expect(line).toContain('<RollingNumber text={words.amount} variant="headline" />');
    expect(line).toContain("words.amount ? `${words.title}: ${words.amount}` : null,");
    expect(line).toContain("...words.notes,");
  });

  it("never hide a stage that has nothing to show now: it stays, and says so", () => {
    expect(line).toContain("disabled={count === 0 && !selected}");
  });
});
