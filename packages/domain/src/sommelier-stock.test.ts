import { describe, expect, it } from "vitest";
import type { CellarItem } from "./cellar";
import { cellarFacts, cellarFactsText, matchCellarItems } from "./cellar-facts";
import { matrixQuestions } from "./sommelier-stock.fixtures";
import type { ChatMessage, SommelierAnswer } from "./sommelier";
import { isStoredAnswer, shownInConversation } from "./sommelier-conversation";
import {
  verdictSaid,
  doesNotChoose,
  peopleOutOfRange,
  pourNeed,
  readStockQuestion,
  reconcileStockClaims,
  resolveStockWine,
  stockAdvice,
  StockAdviceSchema,
  stockFactsText,
  wineStock,
  type StockContext,
} from "./sommelier-stock";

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

const musar15 = wine(1, {
  producer: "Château Musar",
  wineName: "Rouge",
  year: 2015,
  region: "Bekaa Valley",
  count: 5,
});
const musar16 = wine(2, {
  wineId: "w1",
  producer: "Château Musar",
  wineName: "Rouge",
  year: 2016,
  region: "Bekaa Valley",
  count: 3,
});
const tignanello = wine(3, {
  producer: "Antinori",
  wineName: "Tignanello",
  count: 6,
  reserved: { count: 2, title: "Anniversary", on: null },
});
const chablis = wine(4, { producer: "William Fèvre", wineName: "Chablis", type: "white" });
const CELLAR = [musar15, musar16, tignanello, chablis];

const person = (text: string): ChatMessage => ({ role: "user", text });
const sommelier = (text: string): ChatMessage => ({ role: "assistant", text });
const ctx = (kept: string[] | null, hint: string[] | null = null): StockContext => ({ kept, hint });

const REPORTED =
  "Hoeveel flessen heb ik nodig voor 6 personen en hoeveel daarvan liggen er al in mijn kelder?";

function resolve(question: string, context: StockContext, previous: string | null = null) {
  const read = readStockQuestion(question, CELLAR);
  if (!read) throw new Error(`not a stock question: ${question}`);
  return resolveStockWine(question, read, previous, CELLAR, context);
}

describe("which questions are about one discussed wine's bottles", () => {
  it.each([
    REPORTED,
    "hoeveel heb ik hiervan?",
    "Heb ik genoeg voor zes personen?",
    "Hoeveel flessen van deze wijn liggen er?",
    "Hoeveel heb ik daarvan nog?",
    "hoeveel heb ik er nog?",
    "how many of this do I have",
    "How many of these do I have?",
    "do I have enough of it for six",
    "How many bottles of this one do I have left?",
    "How many bottles do I need for 8 people?",
  ])("%s", (question) => {
    expect(readStockQuestion(question)).not.toBeNull();
  });

  it.each([
    "How many bottles of Tignanello do I have?",
    "Hoeveel flessen heb ik in totaal?",
    "How many bottles are in my cellar?",
    "Hoeveel flessen liggen er in mijn kelder?",
    "Do I need to decant it?",
    "How long do I need to decant this wine?",
    "Is this wine old enough to drink?",
    "Is het koud genoeg?",
    "Wat past hierbij?",
    "What goes with roast lamb?",
    "Where is my Musar?",
    "Ribeye on the barbecue. What do I have that goes with it?",
  ])("not: %s", (question) => {
    expect(readStockQuestion(question)).toBeNull();
  });

  it("the reported question points back and asks what is needed", () => {
    expect(readStockQuestion(REPORTED)).toEqual({ pointsBack: true, need: true, counts: true });
  });
});

describe("which wine it is", () => {
  it("the wine of the conversation's latest cards, for every way of pointing back (NL and EN)", () => {
    for (const q of [
      REPORTED,
      "hoeveel heb ik hiervan?",
      "Hoeveel heb ik daarvan?",
      "Hoeveel flessen van deze wijn liggen er?",
      "Heb ik genoeg voor zes personen?",
      "how many of this do I have",
      "How many of these do I have?",
      "do I have enough of it for six",
      "How many bottles of this one do I have?",
    ])
      expect(resolve(q, ctx([tignanello.vintageId])), q).toEqual({
        kind: "wine",
        item: tignanello,
        from: "conversation",
      });
  });

  it("a wine named in the question leads; the conversation only picks its vintage", () => {
    expect(resolve("Hoeveel flessen Tignanello heb ik nodig voor 6 personen?", ctx(null))).toEqual({
      kind: "wine",
      item: tignanello,
      from: "named",
    });
    // Two vintages of Musar, the 2016 was discussed: that one.
    expect(
      resolve("Heb ik genoeg Musar voor zes personen?", ctx([musar16.vintageId])),
    ).toMatchObject({ kind: "wine", item: musar16 });
    // Neither discussed: which vintage?
    expect(resolve("Heb ik genoeg Musar voor zes personen?", ctx(null))).toEqual({
      kind: "which",
      candidates: [musar15, musar16],
    });
  });

  it("several wines discussed: asks which, naming them; never picks one", () => {
    expect(
      resolve("hoeveel heb ik hiervan?", ctx([tignanello.vintageId, chablis.vintageId])),
    ).toEqual({ kind: "which", candidates: [tignanello, chablis] });
  });

  it("several discussed, but the previous question named one of them: that one", () => {
    expect(
      resolve(
        "hoeveel heb ik hiervan?",
        ctx([tignanello.vintageId, chablis.vintageId]),
        "Is de Chablis klaar om te drinken?",
      ),
    ).toMatchObject({ kind: "wine", item: chablis });
  });

  it("different vintages of the same wine: a year in the question picks one, also one not on the cards", () => {
    expect(
      resolve("Hoeveel heb ik van de 2016 daarvan?", ctx([musar15.vintageId, musar16.vintageId])),
    ).toMatchObject({ kind: "wine", item: musar16 });
    expect(
      resolve("En hoeveel heb ik van de 2016 hiervan?", ctx([musar15.vintageId])),
    ).toMatchObject({ kind: "wine", item: musar16 });
    // A vintage the cellar does not have of it: ask, never count another vintage as that one.
    expect(resolve("hoeveel heb ik van de 2012 hiervan?", ctx([musar15.vintageId]))).toEqual({
      kind: "which",
      candidates: [musar15, musar16],
    });
  });

  it("nothing discussed: asks which wine (no number), or is not this path's without pointing back", () => {
    expect(resolve("hoeveel heb ik hiervan?", ctx(null))).toEqual({
      kind: "which",
      candidates: [],
    });
    // Asks what is needed with no wine discussed: asked back which wine (the need is still given), never the
    // cellar's totals.
    expect(resolve("How many bottles do I need for 8 people?", ctx(null))).toEqual({
      kind: "which",
      candidates: [],
    });
    // Sounds like pointing back, asks for no number: answered as before.
    expect(readStockQuestion("Which of these do I have?")).toBeNull();
  });

  it("an id that is not one of the household's cellar wines is ignored (another household, drunk, made up)", () => {
    expect(resolve("hoeveel heb ik hiervan?", ctx(["other-household-vintage"]))).toEqual({
      kind: "which",
      candidates: [],
    });
    expect(
      resolve("hoeveel heb ik hiervan?", ctx(["other-household-vintage", chablis.vintageId])),
    ).toMatchObject({ kind: "wine", item: chablis });
  });

  it("the kept conversation leads; the screen's hint only when the server has none", () => {
    expect(
      resolve("hoeveel heb ik hiervan?", ctx([tignanello.vintageId], [chablis.vintageId])),
    ).toMatchObject({ item: tignanello });
    expect(resolve("hoeveel heb ik hiervan?", ctx(null, [chablis.vintageId]))).toMatchObject({
      item: chablis,
    });
    // A kept answer whose ids are all gone: the hint is the next best thing, also checked.
    expect(
      resolve("hoeveel heb ik hiervan?", ctx(["gone"], ["also-not-ours", chablis.vintageId])),
    ).toMatchObject({ item: chablis });
  });

  it("a name the cellar does not have, without pointing back: not this path's (V1 says it is not there)", () => {
    expect(
      resolve(
        "Hoeveel flessen Opus One heb ik nodig voor 6 personen?",
        ctx([tignanello.vintageId]),
      ),
    ).toEqual({ kind: "which", candidates: [], missing: true });
  });
});

describe("the numbers", () => {
  it("one wine's stock: bottles, reserved, free, sizes in 75 cl", () => {
    expect(wineStock(tignanello)).toEqual({
      vintageId: tignanello.vintageId,
      bottles: 6,
      reserved: 2,
      free: 4,
      formats: [{ ml: 750, count: 6 }],
      standard: 6,
      standardFree: 4,
      standardExact: 6,
      standardFreeExact: 4,
    });
    // Mixed sizes: one magnum, two halves, two 75 cl; one reserved (taken from the largest).
    const mixed = wine(9, {
      count: 5,
      formats: [
        { ml: 1500, count: 1 },
        { ml: 750, count: 2 },
        { ml: 375, count: 2 },
      ],
      reserved: { count: 1, title: "Party", on: null },
    });
    expect(wineStock(mixed)).toMatchObject({
      bottles: 5,
      reserved: 1,
      free: 4,
      formats: [
        { ml: 1500, count: 1 },
        { ml: 750, count: 2 },
        { ml: 375, count: 2 },
      ],
      standard: 5,
      standardFree: 3,
    });
  });

  it("six people without a number of glasses: the dinner rule, shown as an assumption (never a bottle each)", () => {
    expect(pourNeed([person(REPORTED)])).toEqual({
      guests: 6,
      gathering: "dinner",
      glassesEach: 3,
      basis: "rule",
      glassesPerBottle: 6,
      bottles: 3,
    });
    expect(pourNeed([person("do I have enough of it for six")])).toMatchObject({
      guests: 6,
      bottles: 3,
    });
    expect(pourNeed([person("Heb ik genoeg voor een receptie met 10 personen?")])).toMatchObject({
      guests: 10,
      gathering: "reception",
      basis: "rule",
      bottles: 4,
    });
  });

  it("glasses each, when the person says so", () => {
    expect(
      pourNeed([person("Heb ik hier genoeg van voor 6 personen, 2 glazen per persoon?")]),
    ).toEqual({
      guests: 6,
      gathering: "dinner",
      glassesEach: 2,
      basis: "stated",
      glassesPerBottle: 6,
      bottles: 2,
    });
    expect(
      pourNeed([person("We are 8 and drink two glasses each"), person("enough of this one?")]),
    ).toMatchObject({ guests: 8, glassesEach: 2, bottles: 3 });
  });

  it("no number of people: no need, and no guess", () => {
    expect(pourNeed([person("hoeveel heb ik hiervan?")])).toBeNull();
    expect(pourNeed([person("Heb ik genoeg voor vanavond?")])).toBeNull();
  });

  it("a number of people said earlier in the conversation counts", () => {
    expect(
      pourNeed([
        person("We zijn met 8 zaterdag"),
        sommelier("De Tignanello."),
        person("Hoeveel heb ik hiervan?"),
      ]),
    ).toMatchObject({ guests: 8, bottles: 4 });
  });

  it("short, exactly enough, more than enough (in 75 cl bottles, reserved bottles not free)", () => {
    const six = pourNeed([person("for 6 people")])!;
    expect(stockAdvice({ kind: "wine", item: tignanello, from: "named" }, six).enough).toEqual({
      verdict: "more",
      short: 0,
      spare: 1,
    });
    const exact = wine(10, { count: 4, reserved: { count: 1, title: "x", on: null } });
    expect(stockAdvice({ kind: "wine", item: exact, from: "named" }, six).enough).toEqual({
      verdict: "exact",
      short: 0,
      spare: 0,
    });
    // Four half bottles are two 75 cl bottles: one short for six.
    const halves = wine(11, { count: 4, formats: [{ ml: 375, count: 4 }] });
    expect(stockAdvice({ kind: "wine", item: halves, from: "named" }, six).enough).toEqual({
      verdict: "short",
      short: 1,
      spare: 0,
    });
    // A magnum and a 75 cl bottle: exactly the three needed.
    const magnum = wine(12, {
      count: 2,
      formats: [
        { ml: 1500, count: 1 },
        { ml: 750, count: 1 },
      ],
    });
    expect(stockAdvice({ kind: "wine", item: magnum, from: "named" }, six).enough?.verdict).toBe(
      "exact",
    );
  });

  it("the advice is valid as stored, and a kept answer with it is drawn", () => {
    const advice = stockAdvice(
      { kind: "wine", item: tignanello, from: "conversation" },
      pourNeed([person(REPORTED)]),
    );
    expect(StockAdviceSchema.safeParse(advice).success).toBe(true);
    const answer: SommelierAnswer = {
      source: "basic",
      text: null,
      basic: "facts",
      bottles: [],
      reason: null,
      stock: advice,
    };
    expect(isStoredAnswer(answer)).toBe(true);
    expect(isStoredAnswer({ ...answer, stock: { ...advice, v: 2 } })).toBe(false);
  });
});

describe("what the model is shown", () => {
  it("that wine only, with the assumption; never the cellar's totals", () => {
    const advice = stockAdvice(
      { kind: "wine", item: tignanello, from: "conversation" },
      pourNeed([person(REPORTED)]),
    );
    const text = stockFactsText(advice, tignanello, "abc123", "conversation");
    expect(text).toContain("Cellar facts");
    expect(text).toContain("abc123 | Antinori — Tignanello | 2018");
    expect(text).toContain(
      "6 bottles of this wine and vintage; 2 reserved for an occasion; 4 free to open",
    );
    expect(text).toContain(
      "Needed for 6 people at a dinner: 3 standard 75 cl bottles, assuming about 3 glasses each",
    );
    expect(text).toContain("6 glasses per 75 cl bottle");
    expect(text).toContain("more than enough (1 to spare)");
    expect(text).not.toMatch(/In the cellar: \d+ bottles of \d+ different wines/);
  });
});

describe("the app's numbers lead over the model's", () => {
  const advice = stockAdvice(
    { kind: "wine", item: tignanello, from: "conversation" },
    pourNeed([person(REPORTED)]),
  );

  it("drops the reported answer's numbers: one bottle per person, and the whole cellar", () => {
    expect(
      reconcileStockClaims(
        "Voor 6 personen heb je 6 flessen nodig. Je kelder telt 13 flessen van 11 verschillende wijnen.",
        advice,
      ),
    ).toEqual({ text: null, dropped: 2 });
    expect(
      reconcileStockClaims(
        "You need 6 bottles. Your cellar holds 13 bottles of 11 different wines.",
        advice,
      ),
    ).toEqual({ text: null, dropped: 2 });
  });

  it("keeps sentences that state the app's numbers", () => {
    const text =
      "Van de Tignanello 2018 heb je 6 flessen, waarvan 2 gereserveerd: 4 kun je openen. Voor 6 personen heb je ongeveer 3 flessen nodig, uitgaande van 3 glazen per persoon en 6 glazen per fles van 75 cl. Je hebt er dus 1 over.";
    expect(reconcileStockClaims(text, advice)).toEqual({ text, dropped: 0 });
    expect(
      reconcileStockClaims(
        "You need about three bottles; you have four free to open. Enjoy the 2018!",
        advice,
      ),
    ).toMatchObject({ dropped: 0 });
  });

  it("trims only the wrong sentence", () => {
    expect(
      reconcileStockClaims(
        "You have 6 bottles of it. For six people you need six bottles.",
        advice,
      ),
    ).toEqual({ text: "You have 6 bottles of it.", dropped: 1 });
  });

  it("the verdict is the app's: not 'enough' when it is short, not 'short' when it is enough", () => {
    expect(reconcileStockClaims("Je hebt er 4 vrij: te weinig. Proost!", advice)).toEqual({
      text: "Proost!",
      dropped: 1,
    });
    expect(reconcileStockClaims("That is more than enough.", advice)).toMatchObject({ dropped: 0 });
    const short = stockAdvice(
      { kind: "wine", item: wine(20, { count: 2 }), from: "conversation" },
      pourNeed([person(REPORTED)]),
    );
    expect(reconcileStockClaims("Dat is ruim genoeg.", short)).toEqual({ text: null, dropped: 1 });
    expect(reconcileStockClaims("Je komt 1 fles tekort, dus niet genoeg.", short)).toMatchObject({
      dropped: 0,
    });
  });

  it("without a number of people, any number needed is the model's own", () => {
    const noNeed = stockAdvice({ kind: "wine", item: tignanello, from: "conversation" }, null);
    expect(
      reconcileStockClaims("You have 6 bottles. You need 4 bottles for a party.", noNeed),
    ).toEqual({
      text: "You have 6 bottles.",
      dropped: 1,
    });
  });
});

describe("the wines of the kept conversation", () => {
  const answer = (ids: string[], over: Partial<SommelierAnswer> = {}): SommelierAnswer => ({
    source: "ai",
    text: "…",
    basic: null,
    bottles: ids.map((vintageId) => ({ vintageId }) as never),
    reason: null,
    ...over,
  });
  const kept = (pairs: Array<[string, SommelierAnswer]>) => ({
    id: "c1",
    lastActivityAt: "2026-11-30T10:00:00Z",
    messages: pairs.flatMap(([text, a], n) => [
      { id: `q${n}`, role: "user" as const, text },
      { id: `a${n}`, role: "assistant" as const, answer: a, rating: null },
    ]),
  });

  it("the latest kept answer's cards, when it is the conversation being continued", () => {
    const conversation = kept([
      ["What goes with lamb?", answer(["v1", "v3"])],
      ["Tell me about the Tignanello", answer(["v3"])],
    ]);
    const messages = [
      person("What goes with lamb?"),
      sommelier("…"),
      person("Tell me about the Tignanello"),
      sommelier("…"),
      person(REPORTED),
    ];
    expect(shownInConversation(conversation, messages)).toEqual({ cards: ["v3"], asked: false });
  });

  it("an answer without cards is passed over for the one before it", () => {
    const conversation = kept([
      ["Tell me about the Tignanello", answer(["v3"])],
      ["Thanks!", answer([])],
    ]);
    const messages = [
      person("Tell me about the Tignanello"),
      sommelier("…"),
      person("Thanks!"),
      sommelier("…"),
      person("hoeveel heb ik hiervan?"),
    ];
    expect(shownInConversation(conversation, messages)?.cards).toEqual(["v3"]);
  });

  it("not when the latest answer was not kept (the kept copy would be an older one)", () => {
    const conversation = kept([["What goes with lamb?", answer(["v1"])]]);
    const messages = [
      person("What goes with lamb?"),
      sommelier("…"),
      person("Tell me about the Tignanello"),
      sommelier("…"),
      person("hoeveel heb ik hiervan?"),
    ];
    expect(shownInConversation(conversation, messages)).toBeNull();
    expect(shownInConversation(null, messages)).toBeNull();
    expect(shownInConversation(conversation, [person("hoeveel heb ik hiervan?")])).toBeNull();
  });

  it("says when the latest answer asked which wine was meant", () => {
    const which = answer(["v1", "v2"], {
      source: "basic",
      text: null,
      basic: "facts",
      stock: { v: 1, wine: null, candidates: ["v1", "v2"], need: null, enough: null },
    });
    const conversation = kept([["Hoeveel Musar heb ik nodig voor 6?", which]]);
    expect(
      shownInConversation(conversation, [
        person("Hoeveel Musar heb ik nodig voor 6?"),
        sommelier("Welke wijn bedoel je?"),
        person("De 2016"),
      ]),
    ).toEqual({ cards: ["v1", "v2"], asked: true });
  });
});

describe("review of #181: follow-ups that are not about this wine's bottles stay V1's", () => {
  const tig = ctx([tignanello.vintageId]);
  it.each([
    "Heb ik er ook een witte wijn bij?",
    "Heb ik er een dessertwijn bij?",
    "Waar ligt deze wijn?",
    "Waar liggen die flessen van deze wijn?",
    "Heb ik nog iets dat op deze wijn lijkt?",
    "Hoeveel kost deze wijn?",
    "How much is this wine worth?",
    "Do I have anything similar to this one?",
  ])("%s", (question) => {
    expect(readStockQuestion(question)).toBeNull();
  });

  it("a kind of wine the discussed wine is not: not about it", () => {
    // The discussed wine is red: said so, and asked which wine.
    expect(resolve("Hoeveel witte heb ik hiervan?", tig)).toEqual({
      kind: "which",
      candidates: [tignanello],
      notOfKind: "white",
    });
    expect(resolve("Hoeveel rode heb ik hiervan?", tig)).toMatchObject({ item: tignanello });
  });

  it("a named wine the cellar does not have is never counted as the discussed one", () => {
    expect(resolve("Hoeveel heb ik er nog van de Sassicaia?", tig)).toEqual({
      kind: "which",
      candidates: [],
      missing: true,
    });
    expect(resolve("Do I have enough of the sassicaia for 6 people?", tig)).toMatchObject({
      missing: true,
    });
    // Lower-case filler words are not names: still the discussed wine.
    expect(resolve("Is dat genoeg voor 8 personen met kerst?", tig)).toMatchObject({
      item: tignanello,
    });
  });

  it("'is dat genoeg?' points back and asks what is needed", () => {
    expect(readStockQuestion("Is dat genoeg?")).toEqual({
      pointsBack: true,
      need: true,
      counts: true,
    });
    expect(readStockQuestion("Is that enough for 8 people?")).toMatchObject({ need: true });
    expect(readStockQuestion("Is het koud genoeg?")).toBeNull();
    expect(resolve("Is dat genoeg?", tig)).toMatchObject({ item: tignanello });
  });
});

describe("review of #181: the numbers", () => {
  it("decimal glasses each: 1,5 / 1.5 / anderhalf", () => {
    for (const text of [
      "Heb ik hier genoeg van voor 10 personen, 1,5 glas per persoon?",
      "Enough of it for 10 people at 1.5 glasses each?",
      "Heb ik hier genoeg van voor 10 personen, anderhalf glas per persoon?",
    ])
      expect(pourNeed([person(text)]), text).toMatchObject({
        guests: 10,
        glassesEach: 1.5,
        basis: "stated",
        bottles: 3,
      });
  });

  it("a number of people out of range is not replaced by an older one", () => {
    const messages = [
      person("We zijn met 6"),
      sommelier("De Tignanello."),
      person("Heb ik hier genoeg van voor 1000 mensen?"),
    ];
    expect(pourNeed(messages)).toBeNull();
    expect(peopleOutOfRange(messages)).toBe(1000);
    const advice = stockAdvice(
      { kind: "wine", item: tignanello, from: "conversation" },
      pourNeed(messages),
      peopleOutOfRange(messages),
    );
    expect(advice).toMatchObject({ need: null, enough: null, peopleOutOfRange: 1000 });
    expect(StockAdviceSchema.safeParse(advice).success).toBe(true);
    expect(stockFactsText(advice, tignanello, null, "conversation")).toContain(
      "The person named 1000 people",
    );
    // A year is not a number of people.
    expect(peopleOutOfRange([person("Heb ik hier genoeg van voor 2026?")])).toBeNull();
  });

  it("the shown assumption and the maths agree (a reception: 2 glasses each, shown and counted)", () => {
    expect(pourNeed([person("Heb ik hier genoeg van voor een receptie met 9 personen?")])).toEqual({
      guests: 9,
      gathering: "reception",
      glassesEach: 2,
      basis: "rule",
      glassesPerBottle: 6,
      bottles: 3,
    });
  });

  it("three half bottles are 1.5 bottles of 75 cl, and compared as such", () => {
    const halves = wine(30, { count: 3, formats: [{ ml: 375, count: 3 }] });
    expect(wineStock(halves)).toMatchObject({
      standard: 1,
      standardExact: 1.5,
      standardFreeExact: 1.5,
    });
    const two = pourNeed([person("Heb ik hier genoeg van voor 4 personen?")])!;
    expect(stockAdvice({ kind: "wine", item: halves, from: "named" }, two).enough).toEqual({
      verdict: "short",
      short: 0.5,
      spare: 0,
    });
  });
});

describe("review of #181: the model's counts said without a unit", () => {
  // Tignanello: 6 bottles, 2 reserved, 4 free; 6 people need 3.
  const advice = stockAdvice(
    { kind: "wine", item: tignanello, from: "conversation" },
    pourNeed([person(REPORTED)]),
  );
  const short = stockAdvice(
    { kind: "wine", item: wine(31, { count: 2 }), from: "conversation" },
    pourNeed([person(REPORTED)]),
  );

  it.each([
    "Van deze wijn heb je er nog 7 liggen.",
    "Je hebt er nog 5 van.",
    "You have five of them.",
    "There are 9 left.",
    "Open 5 flessen.",
    "Er zijn 3 gereserveerd.",
  ])("drops a wrong count: %s", (text) => {
    expect(reconcileStockClaims(text, advice).text).toBeNull();
  });

  it.each([
    "Van deze wijn heb je er nog 6 liggen.",
    "Je hebt er nog 4 vrij van.",
    "You have four of them free to open.",
    "Er zijn 2 gereserveerd.",
    "Open 3 flessen.",
    "Reken op 2 à 3 glazen per persoon.",
  ])("keeps a right count: %s", (text) => {
    expect(reconcileStockClaims(text, advice).dropped).toBe(0);
  });

  it("'niet tekort' says it is enough: dropped when the app counts it short", () => {
    expect(
      reconcileStockClaims("Van deze wijn heb je er nog 7 liggen. Je komt niet tekort.", short),
    ).toEqual({ text: null, dropped: 2 });
    expect(reconcileStockClaims("You will not be short.", short).text).toBeNull();
    expect(reconcileStockClaims("Je komt niet tekort.", advice).dropped).toBe(0);
    // Two free, three needed: opening three is more than is free.
    expect(reconcileStockClaims("Open 3 flessen.", short).text).toBeNull();
  });

  it("a range of glasses that does not hold the assumption is dropped", () => {
    expect(reconcileStockClaims("Reken op 4 à 5 glazen per persoon.", advice).text).toBeNull();
  });
});

describe("review of #181: the reply to 'which wine?'", () => {
  it("a clarifying answer without cards still marks the reply as naming the wine", () => {
    const which: SommelierAnswer = {
      source: "basic",
      text: null,
      basic: "facts",
      facts: null,
      bottles: [],
      reason: null,
      stock: { v: 1, wine: null, candidates: [], need: null, enough: null },
    };
    const conversation = {
      id: "c1",
      lastActivityAt: "2026-12-01T10:00:00Z",
      messages: [
        { id: "q1", role: "user" as const, text: "Hoeveel heb ik hiervan?" },
        { id: "a1", role: "assistant" as const, answer: which, rating: null },
      ],
    };
    expect(
      shownInConversation(conversation, [
        person("Hoeveel heb ik hiervan?"),
        sommelier("Welke wijn bedoel je?"),
        person("Tignanello"),
      ]),
    ).toEqual({ cards: [], asked: true });
  });
});

describe("re-review of #181: dishes, people and occasions are not wines; nothing accepted gets cellar totals", () => {
  const tig = ctx([tignanello.vintageId]);
  it.each([
    "Hoeveel flessen heb ik nodig voor 6 personen bij de lamsbout en hoeveel daarvan liggen er al in mijn kelder?",
    "Hoeveel heb ik hiervan voor het kerstdiner met de schoonfamilie?",
    "Hoeveel heb ik hiervan voor het diner met Jan en Els?",
    "Hoeveel heb ik hiervan bij de Bourgondische stoofpot?",
    "Heb ik deze wijn nog?",
    "Do I still have this one?",
  ])("counts the discussed wine: %s", (question) => {
    expect(resolve(question, tig)).toMatchObject({ kind: "wine", item: tignanello });
  });

  it("a need for a meal with no wine discussed is V1's advice; a need without one asks which wine", () => {
    expect(resolve("8 guests, roast lamb. Do I have enough bottles?", ctx(null))).toEqual({
      kind: "advice",
    });
    expect(resolve("Ik geef een diner voor 6, hoeveel flessen heb ik nodig?", ctx(null))).toEqual({
      kind: "which",
      candidates: [],
    });
  });

  it.each([
    "Hoeveel graden moet deze wijn hebben?",
    "Hoeveel jaar kan deze wijn nog liggen?",
    "Is twee uur decanteren genoeg voor deze wijn?",
    "Do I have enough time to decant this one?",
  ])("serving and keeping stay V1's: %s", (question) => {
    expect(readStockQuestion(question)).toBeNull();
  });

  it("a count of bottles must be the bottle count; a 75 cl figure only when worded as such", () => {
    // 3 bottles: a magnum and two 75 cl, nothing reserved: 4 bottles of 75 cl.
    const mixed = wine(40, {
      count: 3,
      formats: [
        { ml: 1500, count: 1 },
        { ml: 750, count: 2 },
      ],
    });
    const advice = stockAdvice({ kind: "wine", item: mixed, from: "conversation" }, null);
    expect(reconcileStockClaims("Je hebt er 4 van.", advice).text).toBeNull();
    expect(reconcileStockClaims("Je hebt er 3 van.", advice).dropped).toBe(0);
    expect(reconcileStockClaims("Dat is 4 flessen van 75 cl.", advice).dropped).toBe(0);
  });
});

describe("third review of #181: a count with a time, a year, a price or 'waar' in it is still a count", () => {
  const tig = ctx([tignanello.vintageId]);
  it.each([
    "Hoeveel heb ik hiervan voor 6 personen? We eten om 19 uur.",
    "Hoeveel heb ik hiervan voor de verjaardag van mijn vader, hij wordt 60 jaar?",
    "Do I have enough of this one for 6 people on New Year's Eve?",
    "Heb ik hiervan genoeg voor 8 personen, of moet ik nog wat kopen voor 20 euro?",
    "Hoeveel flessen heb ik hiervan en waar liggen ze?",
  ])("%s", (question) => {
    expect(resolve(question, tig)).toMatchObject({ kind: "wine", item: tignanello });
  });

  it("a first need question with a long evening of 5 hours: which wine, with the need", () => {
    expect(
      resolve(
        "Hoeveel flessen heb ik nodig voor 6 personen? Het wordt een lange avond van 5 uur.",
        ctx(null),
      ),
    ).toEqual({ kind: "which", candidates: [] });
    expect(
      pourNeed([
        person(
          "Hoeveel flessen heb ik nodig voor 6 personen? Het wordt een lange avond van 5 uur.",
        ),
      ]),
    ).toMatchObject({ guests: 6, gathering: "long-evening", bottles: 5 });
  });

  it("a Dutch meal with no wine discussed is V1's advice", () => {
    expect(resolve("We zijn met 8 en eten lamsvlees, heb ik genoeg wijn?", ctx(null))).toEqual({
      kind: "advice",
    });
  });
});

describe("fourth review of #181: a need worded without 'nodig', and a bare count", () => {
  const tig = ctx([tignanello.vintageId]);
  it.each([
    "Hoeveel flessen heb ik voor 6 personen?",
    "How many bottles should I open for 6 people?",
    "Hoeveel flessen moet ik openen voor 6 personen?",
  ])("a need, counted for the discussed wine: %s", (question) => {
    expect(readStockQuestion(question)).toMatchObject({ need: true });
    expect(resolve(question, tig)).toMatchObject({ kind: "wine", item: tignanello });
    expect(pourNeed([person(question)])).toMatchObject({ guests: 6, bottles: 3 });
    // The first turn: the one question back.
    expect(resolve(question, ctx(null))).toEqual({ kind: "which", candidates: [] });
  });

  it.each(["Hoeveel heb ik nog?", "How many do I have left?", "En hoeveel zijn er nog?"])(
    "a bare count after a discussed wine asks: that wine, or the whole cellar? (%s)",
    (question) => {
      expect(readStockQuestion(question)).toMatchObject({ bare: true });
      expect(resolve(question, tig)).toEqual({
        kind: "which",
        candidates: [tignanello],
        orWholeCellar: true,
      });
      // Nothing discussed: V1's whole-cellar question.
      expect(resolve(question, ctx(null))).toEqual({ kind: "v1" });
    },
  );

  it("people and opening words are never read as a wine's name", () => {
    for (const q of [
      "Hoeveel flessen heb ik voor 6 personen?",
      "How many bottles should I open for 6 guests?",
      "Hoeveel moet ik openen voor 8 mensen?",
    ]) {
      const { asked } = matchCellarItems([tignanello], q);
      for (const w of ["personen", "mensen", "guests", "should", "open", "openen", "moet"])
        expect(asked?.unknown ?? [], q).not.toContain(w);
    }
  });
});

describe("fifth review of #181: only bottles or wine are counted as a need", () => {
  it.each([
    "Hoeveel dagen van tevoren moet ik hem rechtop zetten?",
    "Hoeveel cl moet ik per glas schenken?",
    "How many glasses should I pour for each person?",
    "How many people should I invite?",
    "Hoeveel gasten moet ik uitnodigen?",
    "Hoeveel gangen moet ik maken voor 6 personen?",
    "Wat moet ik openen voor 6 personen?",
  ])("V1's, not a need: %s", (question) => {
    expect(readStockQuestion(question)).toBeNull();
  });

  it.each([
    "Hoeveel flessen heb ik voor 6 personen?",
    "How many bottles should I open for 6 people?",
    "Hoeveel flessen moet ik openen voor 6 personen?",
    "Hoeveel moet ik openen voor 6?",
  ])("still a need: %s", (question) => {
    expect(readStockQuestion(question)).toMatchObject({ need: true });
  });

  it("'ja' and 'beide' do not choose", () => {
    for (const reply of ["ja", "Ja.", "beide", "Both", "allebei"])
      expect(doesNotChoose(reply), reply).toBe(true);
    for (const reply of ["De Tignanello", "mijn hele kelder", "de 2016"])
      expect(doesNotChoose(reply), reply).toBe(false);
  });
});

describe("sixth review of #181: every need counts bottles or wine, nothing else", () => {
  it.each([
    "Hoeveel hapjes heb ik nodig voor 6 personen?",
    "Hoeveel karaffen heb ik nodig?",
    "Hoeveel glazen heb ik nodig voor 6?",
    "How many glasses do I need for 6 people?",
    "Heb ik genoeg glazen voor 8 personen?",
    "Do I have enough chairs for 8 people?",
  ])("V1's, not a need: %s", (question) => {
    expect(readStockQuestion(question)).toBeNull();
  });

  it.each([
    REPORTED,
    "Hoeveel flessen heb ik voor 6 personen?",
    "How many bottles should I open for 6 people?",
    "Hoeveel flessen moet ik openen voor 6 personen?",
    "Hoeveel heb ik hiervan nodig voor 6?",
    "Is de Tignanello genoeg voor 6?",
    "Heb ik genoeg Musar voor zes personen?",
    "Do I have enough wine for 8 people?",
    "How much do I need for 6?",
  ])("still a need: %s", (question) => {
    expect(readStockQuestion(question)).toMatchObject({ need: true });
  });
});

describe("seventh review of #181: cellar words and kinds are wine; a kind asks which wine", () => {
  const tig = ctx([tignanello.vintageId]);
  const read = (q: string) => readStockQuestion(q, CELLAR);
  const resolveIn = (q: string, c: StockContext) => resolveStockWine(q, read(q)!, null, CELLAR, c);

  it("a lower-case cellar wine name is wine being counted", () => {
    expect(read("heb ik genoeg tignanello voor 6")).toMatchObject({ need: true });
    expect(resolveIn("heb ik genoeg tignanello voor 6", ctx(null))).toMatchObject({
      kind: "wine",
      item: tignanello,
    });
  });

  it.each([
    "Heb ik genoeg rode wijn voor 6 personen?",
    "Heb ik genoeg rood voor 6 personen?",
    "Hoeveel rode heb ik nodig voor 6?",
  ])("a kind with a need asks which wine of that kind: %s", (q) => {
    expect(read(q)).toMatchObject({ need: true });
    const reds = CELLAR.filter((i) => i.type === "red");
    expect(resolveIn(q, tig)).toEqual({ kind: "which", candidates: reds.slice(0, 4) });
    expect(resolveIn(q, ctx(null))).toEqual({ kind: "which", candidates: reds.slice(0, 4) });
  });

  it("'Hoeveel Hapjes …' is not a wine, however it is written", () => {
    expect(read("Hoeveel Hapjes heb ik nodig voor 6?")).toBeNull();
    expect(read("How many Glasses do I need for 6?")).toBeNull();
  });
});

describe("eighth review of #181: the invariant over a generated matrix", () => {
  const questions = matrixQuestions();
  it("is the whole cross product (7 heads × 9 objects × 6 verbs × 5 people tails)", () => {
    expect(questions).toHaveLength(7 * 9 * 6 * 5);
    expect(questions.filter((q) => q.guarded).length).toBeGreaterThan(1500);
  });

  it("V1's counted facts never carry the cellar's totals for a question with people or a need word", () => {
    const leaks = questions
      .filter((q) => q.guarded)
      .filter((q) => {
        const text = cellarFactsText(
          cellarFacts(CELLAR, [], { units: [], unplaced: [] }, q.text),
          () => null,
        );
        return text.includes("- In the cellar: ") || text.includes("- By kind: ");
      })
      .map((q) => q.text);
    expect(leaks).toEqual([]);
  });
});

describe("eighth review of #181: the three leaks are stock questions", () => {
  const tig = ctx([tignanello.vintageId]);
  it.each([
    "Hoeveel flessen Tignanello moet ik openen voor 6 personen?",
    "Hoeveel Tignanello moet ik openen voor 6?",
  ])("the Tignanello, counted: %s", (q) => {
    expect(readStockQuestion(q, CELLAR)).toMatchObject({ need: true });
    expect(resolve(q, tig)).toMatchObject({ kind: "wine", item: tignanello });
    expect(resolve(q, ctx(null))).toMatchObject({ kind: "wine", item: tignanello });
    expect(pourNeed([person(q)])).toMatchObject({ guests: 6, bottles: 3 });
  });

  it("a kind: the one question back", () => {
    const q = "Hoeveel flessen rode heb ik voor 6 personen?";
    expect(readStockQuestion(q, CELLAR)).toMatchObject({ need: true });
    expect(resolve(q, tig)).toMatchObject({ kind: "which" });
  });

  it("a cellar word is a whole word ('vis' is not Visconti, 'do' is nothing)", () => {
    const visconti = wine(50, { producer: "Visconti", wineName: "Lugana", type: "white" });
    expect(readStockQuestion("Heb ik genoeg vis voor 6 personen?", [visconti])).toBeNull();
    expect(readStockQuestion("Heb ik genoeg visconti voor 6 personen?", [visconti])).toMatchObject({
      need: true,
    });
  });
});

describe("owner's NO-GO: qualitative conclusions", () => {
  const n = (t: string) => verdictSaid(t.toLowerCase().replace(/[^a-z0-9 ]+/g, " "));
  it.each([
    ["Je komt 1 fles tekort.", "short"],
    ["Dat is niet genoeg.", "short"],
    ["Te weinig voor zes.", "short"],
    ["You'll run out.", "short"],
    ["Too few bottles.", "short"],
    ["You are one bottle short.", "short"],
    ["Precies genoeg.", "exact"],
    ["Net genoeg voor zes.", "exact"],
    ["Just enough.", "exact"],
    ["Ruim genoeg.", "plenty"],
    ["Ruim voldoende.", "plenty"],
    ["Meer dan genoeg.", "plenty"],
    ["You have plenty.", "plenty"],
    ["More than enough.", "plenty"],
    ["Je houdt er een over.", "plenty"],
    ["Dat is genoeg.", "enough"],
    ["Je komt niet tekort.", "enough"],
    ["You won't run out.", "enough"],
    ["Waarschijnlijk genoeg.", "enough"],
  ])("%s → %s", (text, verdict) => {
    expect(n(text)).toBe(verdict);
  });

  it.each([
    "Twee uur decanteren is genoeg.",
    "Hij is koud genoeg.",
    "Er zit genoeg zuur in voor de vis.",
    "It has enough acidity for the lamb.",
    "An hour of air is enough.",
    "Lang genoeg op dronk.",
    "Serveer hem op 16 graden; dat is genoeg.",
  ])("about serving or pairing, no conclusion: %s", (text) => {
    expect(n(text)).toBeNull();
  });
});

describe("owner's NO-GO: which size is reserved", () => {
  const magnumAndTwo = (formats?: Array<{ ml: number; count: number }>) =>
    wine(70, {
      count: 3,
      formats: [
        { ml: 1500, count: 1 },
        { ml: 750, count: 2 },
      ],
      reserved: { count: 1, title: "x", on: null, ...(formats ? { formats } : {}) },
    });
  it("recorded: exactly what is free (the magnum kept: 2; a 75 cl kept: 3)", () => {
    expect(wineStock(magnumAndTwo([{ ml: 1500, count: 1 }]))).toMatchObject({
      standardFreeExact: 2,
      reservedFormats: [{ ml: 1500, count: 1 }],
    });
    const kept75 = wineStock(magnumAndTwo([{ ml: 750, count: 1 }]));
    expect(kept75).toMatchObject({
      standardFreeExact: 3,
      reservedFormats: [{ ml: 750, count: 1 }],
    });
    expect(kept75.standardFreeMax).toBeUndefined();
  });

  it("not recorded: a range, counted cautiously with the least, and said so to the model", () => {
    const stock = wineStock(magnumAndTwo());
    expect(stock).toMatchObject({ standardFreeExact: 2, standardFreeMax: 3 });
    const advice = stockAdvice(
      { kind: "wine", item: magnumAndTwo(), from: "conversation" },
      pourNeed([person(REPORTED)]),
    );
    expect(advice.enough).toEqual({ verdict: "short", short: 1, spare: 0 });
    expect(stockFactsText(advice, magnumAndTwo(), null, "conversation")).toContain(
      "is not recorded: between 2 and 3 standard bottles are free to open; the app counts cautiously with 2",
    );
    // A recorded size that does not add up is not used.
    expect(wineStock(magnumAndTwo([{ ml: 375, count: 1 }])).standardFreeMax).toBe(3);
  });
});
