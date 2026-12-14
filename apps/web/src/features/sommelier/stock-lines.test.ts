import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import {
  pourNeed,
  stockAdvice,
  toSommelierBottle,
  type CellarItem,
  type SommelierAnswer,
} from "@cellr/domain";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { plainSentence } from "./plain-sentence";
import { stockLines } from "./stock-lines";
import { shownCards, type Turn } from "./turns";

// One wine's bottles in words, as the app counted them (sommelier-stock.ts), in both languages.
const t = {
  en: createTranslator({ locale: "en", messages: en, namespace: "sommelier" }),
  nl: createTranslator({ locale: "nl", messages: nl, namespace: "sommelier" }),
};
const item = (n: number, over: Partial<CellarItem>): CellarItem =>
  ({
    vintageId: `v${n}`,
    wineId: `w${n}`,
    producer: "Antinori",
    wineName: "Tignanello",
    type: "red",
    year: 2018,
    region: "Tuscany",
    countryCode: "IT",
    count: 3,
    places: [],
    unplaced: 0,
    image: null,
    favorite: false,
    rating: null,
    drink: { phase: "peak" },
    ...over,
  }) as CellarItem;
const tignanello = item(1, {
  reserved: { count: 1, title: "Anniversary", on: null },
  formats: [
    { ml: 1500, count: 1 },
    { ml: 750, count: 2 },
  ],
});
const six = pourNeed([
  {
    role: "user",
    text: "Hoeveel flessen heb ik nodig voor 6 personen en hoeveel daarvan liggen er al in mijn kelder?",
  },
]);

describe("one wine's bottles, said by the app", () => {
  it("the reported scenario: the wine, its sizes, the need with its assumption, and short", () => {
    const stock = stockAdvice({ kind: "wine", item: tignanello, from: "conversation" }, six);
    const bottles = [toSommelierBottle(tignanello)];
    expect(stockLines(stock, bottles, t.nl as never)).toEqual([
      "Antinori Tignanello 2018: 3 flessen in je kelder, 1 gereserveerd, 2 vrij om te openen.",
      "Formaten: 1 magnum (150 cl), 2 × 75 cl; omgerekend 4 flessen van 75 cl. 1 gereserveerd (formaat onbekend): vrij 2 tot 3 flessen van 75 cl; ik reken voorzichtig met 2.",
      "Voor 6 personen aan tafel: 3 flessen van 75 cl (uitgaande van ongeveer 3 glazen per persoon, 6 glazen per fles van 75 cl).",
      "1 fles te weinig: 2 vrij om te openen tegenover 3 nodig.",
      "Zet er eventueel een vergelijkbare wijn bij.",
    ]);
    expect(stockLines(stock, bottles, t.en as never)).toEqual([
      "Antinori Tignanello 2018: 3 bottles in your cellar, 1 reserved, 2 free to open.",
      "Sizes: 1 magnum (150 cl), 2 × 75 cl; equal to 4 bottles of 75 cl. 1 reserved (size not recorded): 2 to 3 bottles of 75 cl free to open; I count cautiously with 2.",
      "For 6 people at dinner: 3 bottles of 75 cl (assuming about 3 glasses each, 6 glasses per 75 cl bottle).",
      "1 bottle short: 2 free to open against 3 needed.",
      "You could add a similar wine to make up the difference.",
    ]);
  });

  it("drawn beside the planner (`possibly`): one wording for one verdict, and nothing else changes", () => {
    const stock = stockAdvice({ kind: "wine", item: tignanello, from: "conversation" }, six);
    const bottles = [toSommelierBottle(tignanello)];
    const plain = stockLines(stock, bottles, t.nl as never);
    const beside = stockLines(stock, bottles, t.nl as never, { possibly: true });
    // 2 to 3 free, 3 needed: not known to be short.
    expect(beside[3]).toBe(
      "Mogelijk 1 fles te weinig: 2 tot 3 vrij om te openen tegenover 3 nodig.",
    );
    expect(beside.filter((_, i) => i !== 3)).toEqual(plain.filter((_, i) => i !== 3));
    expect(stockLines(stock, bottles, t.en as never, { possibly: true })[3]).toBe(
      "Possibly 1 bottle short: 2 to 3 free to open against 3 needed.",
    );
    expect(plainSentence({ stock, bottles } as SommelierAnswer, t.nl as never)).toBe(
      plain.join("\n"),
    );
    // Short whichever bottle is reserved, exactly enough, more than enough, no need: the lines as they always were.
    const need = (text: string) => pourNeed([{ role: "user", text }]);
    for (const text of [
      "Hoeveel flessen heb ik nodig voor 8 personen?",
      "Hoeveel flessen heb ik nodig voor 4 personen?",
      "Hoeveel flessen heb ik nodig voor 2 personen?",
    ]) {
      const other = stockAdvice(
        { kind: "wine", item: tignanello, from: "conversation" },
        need(text),
      );
      expect(stockLines(other, bottles, t.nl as never, { possibly: true }), text).toEqual(
        stockLines(other, bottles, t.nl as never),
      );
    }
    const counted = stockAdvice({ kind: "wine", item: tignanello, from: "conversation" }, null);
    expect(stockLines(counted, bottles, t.nl as never, { possibly: true })).toEqual(
      stockLines(counted, bottles, t.nl as never),
    );
  });

  it("half bottles in 75 cl equivalents (1.5, not 1), and a number of people out of range", () => {
    const halves = item(5, { count: 3, formats: [{ ml: 375, count: 3 }] });
    const stock = stockAdvice({ kind: "wine", item: halves, from: "named" }, null, 1000);
    expect(stockLines(stock, [toSommelierBottle(halves)], t.en as never)).toEqual([
      "Antinori Tignanello 2018: 3 bottles in your cellar, 0 reserved, 3 free to open.",
      "Sizes: 3 half bottles (37.5 cl); equal to 1.5 bottles of 75 cl, 1.5 of them free to open.",
      "I count for 1 to 500 people; 1000 is outside that, so I give no number needed.",
    ]);
  });

  it("one decimal separator per language: 2,5 in Dutch, 2.5 in English, from the same counted numbers", () => {
    // Two 75 cl bottles and a half bottle are 2.5 bottles of 75 cl; six people need 3: short by 0.5.
    const mixed = item(6, {
      count: 3,
      formats: [
        { ml: 750, count: 2 },
        { ml: 375, count: 1 },
      ],
    });
    const stock = stockAdvice({ kind: "wine", item: mixed, from: "conversation" }, six);
    const bottles = [toSommelierBottle(mixed)];
    const dutch = stockLines(stock, bottles, t.nl as never, { possibly: true }).join("\n");
    const english = stockLines(stock, bottles, t.en as never, { possibly: true }).join("\n");
    expect(dutch).toContain("2,5");
    expect(dutch).not.toMatch(/\d\.\d/);
    expect(english).toContain("2.5");
    expect(english).not.toMatch(/\d,\d/);
    // The counted numbers themselves stay numbers: only the words differ.
    expect(stock.wine?.standardFreeExact ?? stock.wine?.standardFree).toBe(2.5);
    expect(stockLines(stock, bottles, t.nl as never)).toHaveLength(
      stockLines(stock, bottles, t.en as never).length,
    );
  });

  it("exactly and more than enough; all 75 cl says no sizes; glasses as the person said", () => {
    const plain = item(2, { count: 4, wineName: "Pavillon", producer: "Margaux" });
    const exact = stockAdvice(
      { kind: "wine", item: plain, from: "named" },
      pourNeed([{ role: "user", text: "Enough of it for 8 people?" }]),
    );
    expect(stockLines(exact, [toSommelierBottle(plain)], t.en as never)).toEqual([
      "Margaux Pavillon 2018: 4 bottles in your cellar, 0 reserved, 4 free to open.",
      "For 8 people at dinner: 4 bottles of 75 cl (assuming about 3 glasses each, 6 glasses per 75 cl bottle).",
      "Exactly enough: 4 free to open, 4 needed.",
    ]);
    const stated = stockAdvice(
      { kind: "wine", item: plain, from: "named" },
      pourNeed([
        { role: "user", text: "Heb ik hier genoeg van voor 6 personen, 2 glazen per persoon?" },
      ]),
    );
    expect(stockLines(stated, [toSommelierBottle(plain)], t.nl as never).slice(1)).toEqual([
      "Voor 6 personen aan tafel: 2 flessen van 75 cl (2 glazen per persoon, zoals je zei, 6 glazen per fles van 75 cl).",
      "Ruim genoeg: 4 vrij om te openen, 2 nodig (2 over).",
    ]);
  });

  it("which wine: names the candidates; none discussed: asks to name it", () => {
    const musar = item(3, { producer: "Château Musar", wineName: "Rouge", year: 2015 });
    const musar16 = item(4, { producer: "Château Musar", wineName: "Rouge", year: 2016 });
    const which = stockAdvice({ kind: "which", candidates: [musar, musar16] }, six);
    const answer: SommelierAnswer = {
      source: "basic",
      text: null,
      basic: "facts",
      facts: null,
      bottles: [toSommelierBottle(musar), toSommelierBottle(musar16)],
      reason: null,
      stock: which,
    };
    expect(plainSentence(answer, t.nl as never)).toBe(
      "Welke wijn bedoel je: Château Musar Rouge 2015 of Château Musar Rouge 2016? Of noem een andere.\nVoor 6 personen aan tafel: 3 flessen van 75 cl (uitgaande van ongeveer 3 glazen per persoon, 6 glazen per fles van 75 cl).",
    );
    const none = stockAdvice({ kind: "which", candidates: [] }, null);
    expect(plainSentence({ ...answer, bottles: [], stock: none }, t.en as never)).toBe(
      "Which wine do you mean? Name it and I will count its bottles.",
    );
  });
});

describe("a wine the cellar does not have", () => {
  it("is said to be missing before the question back", () => {
    const stock = stockAdvice({ kind: "which", candidates: [], missing: true }, six);
    expect(stockLines(stock, [], t.nl as never)[0]).toBe(
      "Die wijn ligt niet in je kelder. Welke wijn bedoel je? Noem hem, dan tel ik de flessen.",
    );
  });
});

describe("a wine the cellar does not have", () => {
  it("is said to be missing before the question back", () => {
    const stock = stockAdvice({ kind: "which", candidates: [], missing: true }, six);
    expect(stockLines(stock, [], t.nl as never)[0]).toBe(
      "Die wijn ligt niet in je kelder. Welke wijn bedoel je? Noem hem, dan tel ik de flessen.",
    );
  });
});

describe("a kind the discussed wine is not", () => {
  it("names it and asks which wine", () => {
    const stock = stockAdvice(
      { kind: "which", candidates: [tignanello], notOfKind: "white" },
      null,
    );
    expect(stockLines(stock, [toSommelierBottle(tignanello)], t.en as never)).toEqual([
      "Antinori Tignanello 2018 is not that kind of wine. Which wine do you mean? Name it and I will count its bottles.",
    ]);
  });
});

describe("a bare count after a discussed wine", () => {
  it("asks: that wine, or the whole cellar?", () => {
    const stock = stockAdvice(
      { kind: "which", candidates: [tignanello], orWholeCellar: true },
      null,
    );
    expect(stockLines(stock, [toSommelierBottle(tignanello)], t.nl as never)).toEqual([
      "Bedoel je Antinori Tignanello 2018, of je hele kelder?",
    ]);
  });
});

describe("the hint the screen sends back", () => {
  const answer = (ids: string[]): Turn => ({
    role: "sommelier",
    answer: {
      source: "ai",
      text: "…",
      basic: null,
      bottles: ids.map((vintageId) => ({ vintageId }) as never),
      reason: null,
    },
  });
  it("the cards of the latest answer that had any", () => {
    expect(
      shownCards([
        { role: "user", text: "a" },
        answer(["v1", "v2"]),
        { role: "user", text: "b" },
        answer([]),
        { role: "user", text: "hoeveel heb ik hiervan?" },
      ]),
    ).toEqual(["v1", "v2"]);
    expect(shownCards([{ role: "user", text: "a" }])).toEqual([]);
    // Only within the turns the server is sent (the last 10): an older answer's cards are not a hint.
    const filler: Turn[] = Array.from({ length: 10 }, (_, i) =>
      i % 2 === 0 ? { role: "user", text: `q${i}` } : answer([]),
    );
    expect(shownCards([{ role: "user", text: "a" }, answer(["v1"]), ...filler])).toEqual([]);
    expect(shownCards([{ role: "user", text: "a" }, answer(["v1"]), ...filler.slice(2)])).toEqual([
      "v1",
    ]);
  });
});

describe("owner's NO-GO: a recorded reserved size is said exactly", () => {
  it("the magnum kept: 2 free, and which one is reserved", () => {
    const item0 = item(60, {
      formats: [
        { ml: 1500, count: 1 },
        { ml: 750, count: 2 },
      ],
      reserved: { count: 1, title: "x", on: null, formats: [{ ml: 1500, count: 1 }] },
    });
    const stock = stockAdvice({ kind: "wine", item: item0, from: "conversation" }, six);
    expect(stockLines(stock, [toSommelierBottle(item0)], t.nl as never)[1]).toBe(
      "Formaten: 1 magnum (150 cl), 2 × 75 cl; omgerekend 4 flessen van 75 cl, waarvan 2 vrij om te openen. Gereserveerd: 1 magnum (150 cl).",
    );
  });
});
