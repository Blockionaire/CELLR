import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { stockLines } from "@/features/sommelier/stock-lines";
import {
  parseSommelierParts,
  type AskSommelier,
  type CellarItem,
  type SavedSommelierConversation,
  type SommelierAnswer,
} from "@cellr/domain";
import type { GenerateObjectRequest, LlmProvider } from "@/server/ai/types";
import { createSommelierService, type SommelierAskContext } from "./service";
import { createSommelierChatService } from "./conversation";
import type { SommelierConversationRepository } from "./types";

/**
 * ONE WINE'S BOTTLES IN A CONVERSATION ABOUT IT (P1, private beta). A person talked with the sommelier about one wine,
 * then asked "Hoeveel flessen heb ik nodig voor 6 personen en hoeveel daarvan liggen er al in mijn kelder?". The
 * answer was "you need 6 bottles; your cellar holds 13 bottles of 11 different wines": the question did not name the
 * wine, so the facts fell back to the whole cellar, and the need was the model's own (a bottle each). Now the wine
 * is the conversation's (its cards, from the kept conversation or the screen's hint, checked against the household's
 * cellar), and its numbers and the need are counted in code, with the assumption shown.
 */

const NOW = new Date("2026-12-01T12:00:00Z");

const wine = (n: number, over: Partial<CellarItem>): CellarItem => ({
  vintageId: `${(0x500000 + n).toString(16)}ee-0000-4000-8000-000000000000`,
  wineId: `w${n}`,
  producer: `Producer ${n}`,
  wineName: `Wine ${n}`,
  type: "red",
  year: 2018,
  region: "Tuscany",
  countryCode: "IT",
  count: 1,
  places: ["Fridge"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: {
    source: "ai",
    reliable: true,
    uncertain: false,
    phase: "peak",
    from: 2024,
    until: 2032,
    urgency: 5,
    yearsUntilOpen: null,
    yearsLeft: 6,
    position: 0.4,
  },
  ...over,
});

// 13 bottles of 11 different wines, as in the report: the discussed wine is one of them.
const TIGNANELLO = wine(1, {
  producer: "Antinori",
  wineName: "Tignanello",
  count: 3,
  reserved: { count: 1, title: "Anniversary", on: null },
  formats: [
    { ml: 1500, count: 1 },
    { ml: 750, count: 2 },
  ],
});
const MUSAR_2015 = wine(2, {
  producer: "Château Musar",
  wineName: "Rouge",
  year: 2015,
  region: "Bekaa Valley",
  countryCode: "LB",
});
const MUSAR_2016 = wine(3, {
  producer: "Château Musar",
  wineName: "Rouge",
  year: 2016,
  region: "Bekaa Valley",
  countryCode: "LB",
});
const CHABLIS = wine(4, { producer: "William Fèvre", wineName: "Chablis", type: "white" });
const CELLAR: CellarItem[] = [
  TIGNANELLO,
  MUSAR_2015,
  MUSAR_2016,
  CHABLIS,
  ...Array.from({ length: 7 }, (_, i) => wine(10 + i, {})),
];
const OTHER_HOUSEHOLD = "999999ee-0000-4000-8000-000000000000";

const ref = (i: CellarItem) => i.vintageId.replace(/-/g, "").slice(0, 6);
const REPORTED =
  "Hoeveel flessen heb ik nodig voor 6 personen en hoeveel daarvan liggen er al in mijn kelder?";
const ABOUT_TIGNANELLO: AskSommelier["messages"] = [
  { role: "user", text: "Vertel me eens over de Tignanello." },
  { role: "assistant", text: "De Tignanello 2018 is een krachtige Toscaan, nu op dronk." },
  { role: "user", text: REPORTED },
];

interface Run {
  answer: SommelierAnswer;
  asked: GenerateObjectRequest<unknown>[];
  spent: number;
  reads: { storage: number; kept: number };
}

async function ask(
  request: AskSommelier,
  options: {
    parts?: string;
    model?: string | "down" | "none";
    refs?: string[];
    kept?: { cards: string[]; asked: boolean } | null;
    locale?: string;
    cellar?: CellarItem[];
  } = {},
): Promise<Run> {
  const asked: GenerateObjectRequest<unknown>[] = [];
  const reads = { storage: 0, kept: 0 };
  let spent = 0;
  const llm: LlmProvider = {
    async generateObject<T>(req: GenerateObjectRequest<T>) {
      asked.push(req as GenerateObjectRequest<unknown>);
      const usage = { model: "chat-model", tokensIn: 600, tokensOut: 80, latencyMs: 900 };
      if (options.model === "down")
        return { ok: false as const, kind: "unavailable" as const, message: "down", usage };
      return {
        ok: true as const,
        value: req.parse({
          answer: options.model ?? "De Tignanello.",
          bottle_refs: options.refs ?? [ref(TIGNANELLO)],
          verdict: "not_pairing",
          buy: [],
          used_taste: false,
        }),
        usage,
      };
    },
  };
  const service = createSommelierService({
    cellar: async () => {
      const items = options.cellar ?? CELLAR;
      return { items, bottleCount: items.reduce((s, i) => s + i.count, 0) };
    },
    storage: async () => {
      reads.storage++;
      return [];
    },
    racks: async () => ({ units: [], unplaced: [] }),
    tonight: async (r) => ({ dish: r.dish, occasion: r.occasion, picks: [], considered: 0 }),
    llm: options.model === "none" ? null : llm,
    ...(options.parts !== undefined ? { parts: parseSommelierParts(options.parts) } : {}),
    profiles: async () => new Map(),
    now: () => NOW,
    spend: async () => {
      spent++;
    },
    householdId: async () => "h1",
    locale: async () => options.locale ?? "nl",
    recordUsage: async () => {},
  });
  const context: SommelierAskContext | undefined =
    options.kept === undefined
      ? undefined
      : {
          shown: async () => {
            reads.kept++;
            return options.kept ?? null;
          },
        };
  const answer = await service.ask(request, undefined, context);
  return { answer, asked, spent, reads };
}

const keptTignanello = { cards: [TIGNANELLO.vintageId], asked: false };
const PRODUCTION = "annotate,quantities";

describe("the reported scenario: a conversation about one wine, then how many for 6 people", () => {
  it("answers about that wine only: its bottles, the need for 6 with the assumption, the comparison", async () => {
    const { answer, asked } = await ask(
      { messages: ABOUT_TIGNANELLO },
      {
        parts: PRODUCTION,
        kept: keptTignanello,
        model:
          "Voor 6 personen heb je ongeveer 3 flessen nodig. Je hebt er 3, waarvan 1 gereserveerd: ruim genoeg.",
      },
    );
    expect(answer.stock).toEqual({
      v: 1,
      wine: {
        vintageId: TIGNANELLO.vintageId,
        bottles: 3,
        reserved: 1,
        free: 2,
        formats: [
          { ml: 1500, count: 1 },
          { ml: 750, count: 2 },
        ],
        standard: 4,
        standardFree: 2,
        standardExact: 4,
        standardFreeExact: 2,
        // Which size the reserved bottle is was not recorded here: 2 to 3 free, counted with 2.
        standardFreeMax: 3,
      },
      candidates: [],
      need: {
        guests: 6,
        gathering: "dinner",
        glassesEach: 3,
        basis: "rule",
        glassesPerBottle: 6,
        bottles: 3,
      },
      enough: { verdict: "short", short: 1, spare: 0 },
      words: "trimmed",
    });
    expect(answer.bottles.map((b) => b.vintageId)).toEqual([TIGNANELLO.vintageId]);
    // The model was shown that wine's facts, never the cellar's totals.
    const user = asked[0]!.user;
    expect(user).toContain("Cellar facts");
    expect(user).toContain(`${ref(TIGNANELLO)} | Antinori — Tignanello | 2018`);
    expect(user).toContain(
      "3 bottles of this wine and vintage; 1 reserved for an occasion; 2 free to open",
    );
    expect(user).toContain("1 × 150 cl (magnum), 2 × 75 cl");
    expect(user).toContain(
      "Needed for 6 people at a dinner: 3 standard 75 cl bottles, assuming about 3 glasses each",
    );
    expect(user).toContain(
      "between 2 and 3 standard bottles are free to open; the app counts cautiously with 2",
    );
    expect(user).toContain("2 free to open against 3 needed: 1 short");
    expect(user).not.toContain("In the cellar: 13 bottles");
    expect(user).not.toMatch(/different wines/);
    // The model's "ruim genoeg" contradicts the app's verdict (1 short): that sentence is left out; its correct
    // sentence about the need stays.
    expect(answer.text).toBe("Voor 6 personen heb je ongeveer 3 flessen nodig.");
    expect(answer.text).not.toContain("ruim genoeg");
    // No whole-cellar facts, no separate guest count, no verdict or buying advice.
    expect(answer.facts).toBeUndefined();
    expect(answer.quantity).toBeUndefined();
    expect(answer.verdict).toBeNull();
    expect(answer.buy).toEqual([]);
  });

  it("the model's own numbers of the report (a bottle each, the whole cellar) are left out", async () => {
    const { answer } = await ask(
      { messages: ABOUT_TIGNANELLO },
      {
        parts: PRODUCTION,
        kept: keptTignanello,
        model:
          "Voor 6 personen heb je 6 flessen nodig. Je kelder telt 13 flessen van 11 verschillende wijnen.",
      },
    );
    expect(answer.source).toBe("ai");
    expect(answer.text).toBe("De app heeft deze wijn voor je geteld: zie hieronder.");
    expect(answer.stock?.words).toBe("replaced");
    expect(answer.stock?.need?.bottles).toBe(3);
  });

  it("is the same fix with no V1+ part on (it is V1's own fact path)", async () => {
    const on = await ask(
      { messages: ABOUT_TIGNANELLO },
      { parts: PRODUCTION, kept: keptTignanello },
    );
    const off = await ask({ messages: ABOUT_TIGNANELLO }, { kept: keptTignanello });
    expect(off.answer.stock).toEqual(on.answer.stock);
    expect(off.asked[0]!.user).toEqual(on.asked[0]!.user);
  });

  it("with the screen's hint instead of a kept conversation (keeping failed, or none)", async () => {
    const { answer } = await ask(
      { messages: ABOUT_TIGNANELLO, shown: [TIGNANELLO.vintageId] },
      { parts: PRODUCTION },
    );
    expect(answer.stock?.wine?.vintageId).toBe(TIGNANELLO.vintageId);
  });

  it("through the kept conversation, end to end: the server's own copy decides, not the hint", async () => {
    const conversation: SavedSommelierConversation = {
      id: "c1",
      lastActivityAt: "2026-12-01T11:00:00Z",
      messages: [
        { id: "q1", role: "user", text: ABOUT_TIGNANELLO[0]!.text },
        {
          id: "a1",
          role: "assistant",
          rating: null,
          answer: {
            source: "ai",
            text: ABOUT_TIGNANELLO[1]!.text,
            basic: null,
            bottles: [{ vintageId: TIGNANELLO.vintageId } as never],
            reason: null,
          },
        },
      ],
    };
    const repo: SommelierConversationRepository = {
      current: async (householdId) => (householdId === "h1" ? conversation : null),
      findExchange: async () => null,
      clear: async () => {},
      rate: async () => null,
    };
    let answer: SommelierAnswer | null = null;
    const chat = createSommelierChatService({
      ask: async (request, _observe, context) => {
        const run = await ask(request, {
          parts: PRODUCTION,
          kept: (await context?.shown?.()) ?? null,
        });
        answer = run.answer;
        return run.answer;
      },
      repo,
      record: async () => null,
      userId: "u1",
      householdId: async () => "h1",
    });
    await chat.ask({
      messages: ABOUT_TIGNANELLO,
      questionId: "6f9619ff-8b86-4011-b42d-00c04fc964ff",
      // The hint points elsewhere: the kept conversation leads.
      shown: [CHABLIS.vintageId],
    });
    expect(answer!.stock?.wine?.vintageId).toBe(TIGNANELLO.vintageId);
  });
});

describe("routing", () => {
  it("several wines discussed: one question asked back, naming them; no number, no model, nothing spent", async () => {
    const run = await ask(
      {
        messages: [
          { role: "user", text: "Wat past bij lamsvlees?" },
          { role: "assistant", text: "De Tignanello, of fris: de Chablis." },
          { role: "user", text: "Hoeveel heb ik hiervan?" },
        ],
      },
      {
        parts: PRODUCTION,
        kept: { cards: [TIGNANELLO.vintageId, CHABLIS.vintageId], asked: false },
      },
    );
    expect(run.answer).toMatchObject({
      source: "basic",
      basic: "facts",
      facts: null,
      text: null,
      stock: { wine: null, candidates: [TIGNANELLO.vintageId, CHABLIS.vintageId], enough: null },
    });
    expect(run.answer.bottles.map((b) => b.vintageId)).toEqual([
      TIGNANELLO.vintageId,
      CHABLIS.vintageId,
    ]);
    expect(run.asked).toHaveLength(0);
    expect(run.spent).toBe(0);
  });

  it("the reply to that question makes it clear: the wine, with the need said before", async () => {
    const run = await ask(
      {
        messages: [
          { role: "user", text: "Heb ik genoeg Musar voor 6 personen?" },
          {
            role: "assistant",
            text: "Welke wijn bedoel je: Château Musar Rouge 2015 of Château Musar Rouge 2016?",
          },
          { role: "user", text: "De 2016" },
        ],
      },
      { kept: { cards: [MUSAR_2015.vintageId, MUSAR_2016.vintageId], asked: true } },
    );
    expect(run.answer.stock?.wine?.vintageId).toBe(MUSAR_2016.vintageId);
    expect(run.answer.stock?.need?.guests).toBe(6);
    expect(run.answer.stock?.enough).toEqual({ verdict: "short", short: 2, spare: 0 });
  });

  it("no wine in the conversation: asks which wine, and gives no stock number", async () => {
    const run = await ask(
      { messages: [{ role: "user", text: "Hoeveel heb ik hiervan?" }] },
      { parts: PRODUCTION, kept: null },
    );
    expect(run.answer.stock).toEqual({
      v: 1,
      wine: null,
      candidates: [],
      need: null,
      enough: null,
    });
    expect(run.answer.bottles).toEqual([]);
    expect(run.asked).toHaveLength(0);
  });

  it("an id from another household (or no longer in the cellar) is ignored", async () => {
    const run = await ask(
      { messages: ABOUT_TIGNANELLO, shown: [OTHER_HOUSEHOLD] },
      { parts: PRODUCTION, kept: { cards: [OTHER_HOUSEHOLD], asked: false } },
    );
    expect(run.answer.stock).toMatchObject({ wine: null, candidates: [] });
    expect(run.asked).toHaveLength(0);
  });

  it("the whole cellar, when that is what is asked: as before (counted facts of the whole cellar)", async () => {
    const run = await ask(
      {
        messages: [
          ...ABOUT_TIGNANELLO.slice(0, 2),
          { role: "user", text: "Hoeveel flessen heb ik in totaal?" },
        ],
      },
      { parts: PRODUCTION, kept: keptTignanello, refs: [] },
    );
    expect(run.answer.stock).toBeUndefined();
    expect(run.asked[0]!.user).toContain("In the cellar: 13 bottles of 11 different wines");
    expect(run.reads.kept).toBe(0);
  });

  it("an explicitly named wine is that wine, also without a conversation", async () => {
    const run = await ask(
      { messages: [{ role: "user", text: "Do I have enough Tignanello for 4 people?" }] },
      { parts: PRODUCTION, locale: "en" },
    );
    expect(run.answer.stock).toMatchObject({
      wine: { vintageId: TIGNANELLO.vintageId, standardFree: 2 },
      need: { guests: 4, bottles: 2 },
      enough: { verdict: "exact", short: 0, spare: 0 },
    });
  });

  it("glasses each, when the person says so", async () => {
    const run = await ask(
      {
        messages: [
          ...ABOUT_TIGNANELLO.slice(0, 2),
          { role: "user", text: "Heb ik hier genoeg van voor 6 personen, 1 glas per persoon?" },
        ],
      },
      { kept: keptTignanello },
    );
    expect(run.answer.stock).toMatchObject({
      need: { guests: 6, glassesEach: 1, basis: "stated", bottles: 1 },
      enough: { verdict: "more", spare: 1 },
    });
  });

  it("the model down, or no model: the counted answer without words of a model", async () => {
    for (const model of ["down", "none"] as const) {
      const run = await ask(
        { messages: ABOUT_TIGNANELLO },
        { parts: PRODUCTION, kept: keptTignanello, model },
      );
      expect(run.answer).toMatchObject({
        source: "basic",
        basic: "facts",
        text: null,
        reason: model === "none" ? "ai-off" : "ai-down",
      });
      expect(run.answer.stock?.wine?.vintageId).toBe(TIGNANELLO.vintageId);
    }
  });

  it("the owner's log line says which way it went (codes only, never the wine)", async () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    await ask({ messages: ABOUT_TIGNANELLO }, { parts: PRODUCTION, kept: keptTignanello });
    await ask(
      { messages: [{ role: "user", text: "Hoeveel heb ik hiervan?" }] },
      { parts: PRODUCTION, kept: null },
    );
    const lines = spy.mock.calls
      .map((c) => JSON.parse(String(c[0])) as Record<string, unknown>)
      .filter((l) => l.event === "sommelier_answer");
    spy.mockRestore();
    expect(lines).toEqual([
      expect.objectContaining({ stock: "wine", stockWords: "kept", quantity: false }),
      expect.objectContaining({ stock: "which", stockWords: null }),
    ]);
    expect(JSON.stringify(lines)).not.toContain("Tignanello");
  });

  it("with the check on, the model is checked against the wine's counted facts", async () => {
    const run = await ask(
      { messages: ABOUT_TIGNANELLO },
      {
        parts: `check,${PRODUCTION}`,
        kept: keptTignanello,
        model: "Van de Tignanello heb je 3 flessen; voor 6 personen heb je 3 flessen nodig.",
      },
    );
    expect(run.answer.check?.text).toBe("kept");
    expect(run.answer.stock?.words).toBe("kept");
    expect(run.answer.text).toBe(
      "Van de Tignanello heb je 3 flessen; voor 6 personen heb je 3 flessen nodig.",
    );
  });

  it("Tonight is not this path's", async () => {
    const run = await ask(
      { messages: ABOUT_TIGNANELLO, mode: "tonight", shown: [TIGNANELLO.vintageId] },
      { parts: PRODUCTION },
    );
    expect(run.answer.stock).toBeUndefined();
  });

  it("a question that does not point back nor ask for a need is not this path's, and reads nothing kept", async () => {
    const run = await ask(
      {
        messages: [
          ...ABOUT_TIGNANELLO.slice(0, 2),
          { role: "user", text: "Wat past bij lamsvlees?" },
        ],
      },
      { parts: PRODUCTION, kept: keptTignanello, model: "De Tignanello." },
    );
    expect(run.answer.stock).toBeUndefined();
    expect(run.reads.kept).toBe(0);
  });
});

describe("review of #181", () => {
  const discussed = (text: string): AskSommelier => ({
    messages: [...ABOUT_TIGNANELLO.slice(0, 2), { role: "user", text }],
  });

  it("follow-ups about other wines, where it lies or its price stay V1's (never its stock)", async () => {
    for (const text of [
      "Heb ik er ook een witte wijn bij?",
      "Heb ik er een dessertwijn bij?",
      "Waar ligt deze wijn?",
      "Heb ik nog iets dat op deze wijn lijkt?",
      "Hoeveel kost deze wijn?",
    ]) {
      const run = await ask(discussed(text), {
        parts: PRODUCTION,
        kept: keptTignanello,
        refs: [],
      });
      expect(run.answer.stock, text).toBeUndefined();
    }
    // Where: V1's own counted facts of where, as on main.
    const where = await ask(discussed("Waar ligt deze wijn?"), {
      parts: PRODUCTION,
      kept: keptTignanello,
      refs: [],
    });
    expect(where.asked[0]!.user).toContain("In the cellar: 13 bottles");
  });

  it("a named wine the cellar does not have is never counted as the discussed one", async () => {
    const run = await ask(discussed("Hoeveel heb ik er nog van de Sassicaia?"), {
      parts: PRODUCTION,
      kept: keptTignanello,
      refs: [],
    });
    expect(run.answer.stock).toMatchObject({ wine: null, candidates: [], missing: true });
    expect(run.asked).toHaveLength(0);
  });

  it("dishes, people and occasions in the question: still the discussed wine, never the cellar's totals", async () => {
    for (const text of [
      "Hoeveel flessen heb ik nodig voor 6 personen bij de lamsbout en hoeveel daarvan liggen er al in mijn kelder?",
      "Hoeveel heb ik hiervan voor het kerstdiner met de schoonfamilie?",
      "Hoeveel heb ik hiervan voor het diner met Jan en Els?",
      "Hoeveel heb ik hiervan bij de Bourgondische stoofpot?",
      "Heb ik deze wijn nog?",
    ]) {
      const run = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(run.answer.stock?.wine?.vintageId, text).toBe(TIGNANELLO.vintageId);
      expect(run.asked[0]!.user, text).not.toContain("different wines");
    }
  });

  it("a need with no wine discussed never puts the cellar's totals in the prompt", async () => {
    const which = await ask(
      {
        messages: [
          { role: "user", text: "Ik geef een diner voor 6, hoeveel flessen heb ik nodig?" },
        ],
      },
      { parts: PRODUCTION, kept: null },
    );
    expect(which.answer.stock).toMatchObject({ wine: null, need: { guests: 6, bottles: 3 } });
    expect(which.asked).toHaveLength(0);
    // A meal: V1's advice with the guests counted, no cellar totals.
    const meal = await ask(
      { messages: [{ role: "user", text: "8 guests, roast lamb. Do I have enough bottles?" }] },
      { parts: PRODUCTION, kept: null, locale: "en" },
    );
    expect(meal.answer.stock).toBeUndefined();
    expect(meal.asked[0]!.user).not.toContain("Cellar facts");
    expect(meal.asked[0]!.user).toContain("- 8 people, a dinner.");
    expect(meal.answer.quantity).toMatchObject({ guests: 8 });
  });

  it("serving and keeping questions stay V1's (no count)", async () => {
    for (const text of [
      "Hoeveel graden moet deze wijn hebben?",
      "Hoeveel jaar kan deze wijn nog liggen?",
      "Is twee uur decanteren genoeg voor deze wijn?",
      "Do I have enough time to decant this one?",
    ]) {
      const run = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(run.answer.stock, text).toBeUndefined();
    }
  });

  it("'is dat genoeg voor 8 personen met kerst?' is the discussed wine, for 8", async () => {
    const run = await ask(discussed("Is dat genoeg voor 8 personen met kerst?"), {
      kept: keptTignanello,
    });
    expect(run.answer.stock).toMatchObject({
      wine: { vintageId: TIGNANELLO.vintageId },
      need: { guests: 8, bottles: 4 },
      enough: { verdict: "short", short: 2 },
    });
  });

  it("a first question of what is needed: which wine, with the need, never the cellar's totals", async () => {
    const run = await ask(
      { messages: [{ role: "user", text: "Hoeveel flessen heb ik nodig voor 6 personen?" }] },
      { parts: PRODUCTION, kept: null },
    );
    expect(run.answer.stock).toMatchObject({ wine: null, candidates: [], need: { bottles: 3 } });
    expect(run.answer.facts).toBeNull();
    expect(run.asked).toHaveLength(0);
  });

  it("the reply naming the wine after 'which wine do you mean?' is counted", async () => {
    const run = await ask(
      {
        messages: [
          { role: "user", text: "Hoeveel heb ik hiervan voor 6 personen?" },
          { role: "assistant", text: "Welke wijn bedoel je?" },
          { role: "user", text: "Tignanello" },
        ],
      },
      { kept: { cards: [], asked: true } },
    );
    expect(run.answer.stock).toMatchObject({
      wine: { vintageId: TIGNANELLO.vintageId },
      need: { guests: 6, bottles: 3 },
    });
  });

  it("a number of people out of range is said to be so; the older number does not take its place", async () => {
    const run = await ask(
      {
        messages: [
          { role: "user", text: "We zijn met 6. Vertel me over de Tignanello." },
          { role: "assistant", text: "De Tignanello 2018." },
          { role: "user", text: "Heb ik hier genoeg van voor 1000 mensen?" },
        ],
      },
      { kept: keptTignanello },
    );
    expect(run.answer.stock).toMatchObject({ need: null, enough: null, peopleOutOfRange: 1000 });
    expect(run.asked[0]!.user).toContain("The person named 1000 people");
  });
});

describe("third review of #181: no cellar totals unless the whole cellar is asked about", () => {
  const discussed = (text: string): AskSommelier => ({
    messages: [...ABOUT_TIGNANELLO.slice(0, 2), { role: "user", text }],
  });
  const TOTALS = "In the cellar: 13 bottles";

  it("the reported scenario and five phrasings with a time, a year, a price or 'waar': that wine, no totals", async () => {
    for (const text of [
      REPORTED,
      "Hoeveel heb ik hiervan voor 6 personen? We eten om 19 uur.",
      "Hoeveel heb ik hiervan voor de verjaardag van mijn vader, hij wordt 60 jaar?",
      "Do I have enough of this one for 6 people on New Year's Eve?",
      "Heb ik hiervan genoeg voor 8 personen, of moet ik nog wat kopen voor 20 euro?",
      "Hoeveel flessen heb ik hiervan en waar liggen ze?",
    ]) {
      const run = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(run.answer.stock?.wine?.vintageId, text).toBe(TIGNANELLO.vintageId);
      expect(run.asked[0]!.user, text).not.toContain(TOTALS);
      expect(run.asked[0]!.user, text).not.toContain("different wines");
    }
  });

  it("a first need question with a long evening: which wine and the need, no model, no totals", async () => {
    const run = await ask(
      {
        messages: [
          {
            role: "user",
            text: "Hoeveel flessen heb ik nodig voor 6 personen? Het wordt een lange avond van 5 uur.",
          },
        ],
      },
      { parts: PRODUCTION, kept: null },
    );
    expect(run.answer.stock).toMatchObject({ wine: null, need: { guests: 6, bottles: 5 } });
    expect(run.asked).toHaveLength(0);
  });

  it("a Dutch meal with no wine discussed: V1's advice with the guests, no cellar facts", async () => {
    const run = await ask(
      {
        messages: [{ role: "user", text: "We zijn met 8 en eten lamsvlees, heb ik genoeg wijn?" }],
      },
      { parts: PRODUCTION, kept: null },
    );
    expect(run.answer.stock).toBeUndefined();
    expect(run.asked[0]!.user).not.toContain("Cellar facts");
    expect(run.answer.quantity).toMatchObject({ guests: 8 });
  });

  it("a need naming a wine the cellar does not have: said missing, no model, no totals", async () => {
    const run = await ask(
      {
        messages: [
          { role: "user", text: "Hoeveel flessen Opus One heb ik nodig voor 6 personen?" },
        ],
      },
      { kept: null, refs: [] },
    );
    expect(run.answer.stock).toMatchObject({ wine: null, missing: true, need: { guests: 6 } });
    expect(run.asked).toHaveLength(0);
  });

  it("V1's own facts path (no stock question) leaves the totals out for a wine that is not there", async () => {
    const run = await ask(
      { messages: [{ role: "user", text: "How many bottles of Opus One do I have?" }] },
      { kept: null, refs: [], locale: "en" },
    );
    expect(run.answer.stock).toBeUndefined();
    expect(run.asked[0]!.user).toContain("Cellar facts");
    expect(run.asked[0]!.user).not.toContain(TOTALS);
  });

  it("genuine whole-cellar questions still get the totals (NL and EN, parts on and off)", async () => {
    for (const parts of [PRODUCTION, undefined])
      for (const text of [
        "Hoeveel flessen heb ik in totaal?",
        "Hoeveel flessen liggen er in mijn kelder?",
        "How many bottles are in my cellar?",
        "How many bottles do I have?",
      ]) {
        const run = await ask(discussed(text), {
          ...(parts ? { parts } : {}),
          kept: keptTignanello,
          refs: [],
        });
        expect(run.answer.stock, text).toBeUndefined();
        expect(run.asked[0]!.user, text).toContain(
          "In the cellar: 13 bottles of 11 different wines",
        );
      }
  });

  it("'hoeveel witte heb ik hiervan?' about a red: says so and asks which wine", async () => {
    const run = await ask(discussed("Hoeveel witte heb ik hiervan?"), {
      parts: PRODUCTION,
      kept: keptTignanello,
    });
    expect(run.answer.stock).toMatchObject({
      wine: null,
      candidates: [TIGNANELLO.vintageId],
      notOfKind: "white",
    });
    expect(run.asked).toHaveLength(0);
  });
});

describe("fourth review of #181: needs without 'nodig', bare counts, no 'Wines matching' for people", () => {
  const discussed = (text: string): AskSommelier => ({
    messages: [...ABOUT_TIGNANELLO.slice(0, 2), { role: "user", text }],
  });

  it("a need worded as a count for people or to open: the discussed wine, the need, the verdict", async () => {
    for (const text of [
      "Hoeveel flessen heb ik voor 6 personen?",
      "How many bottles should I open for 6 people?",
      "Hoeveel flessen moet ik openen voor 6 personen?",
    ]) {
      const run = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(run.answer.stock, text).toMatchObject({
        wine: { vintageId: TIGNANELLO.vintageId },
        need: { guests: 6, bottles: 3, basis: "rule" },
        enough: { verdict: "short", short: 1 },
      });
      expect(run.asked[0]!.user, text).not.toContain("Wines matching");
      expect(run.asked[0]!.user, text).not.toContain("In the cellar: 13 bottles");
    }
    // The first turn: the one question back, no model.
    const first = await ask(
      { messages: [{ role: "user", text: "Hoeveel flessen heb ik voor 6 personen?" }] },
      { parts: PRODUCTION, kept: null },
    );
    expect(first.answer.stock).toMatchObject({ wine: null, candidates: [], need: { guests: 6 } });
    expect(first.asked).toHaveLength(0);
  });

  it("'hoeveel heb ik nog?' after a discussed wine: that wine or the whole cellar, asked, no totals", async () => {
    for (const text of ["Hoeveel heb ik nog?", "How many do I have left?"]) {
      const run = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(run.answer.stock, text).toMatchObject({
        wine: null,
        candidates: [TIGNANELLO.vintageId],
        orWholeCellar: true,
      });
      expect(run.asked, text).toHaveLength(0);
    }
    // With nothing discussed it stays V1's whole-cellar question.
    const alone = await ask(
      { messages: [{ role: "user", text: "Hoeveel heb ik nog?" }] },
      { kept: null, refs: [] },
    );
    expect(alone.answer.stock).toBeUndefined();
    expect(alone.asked[0]!.user).toContain("In the cellar: 13 bottles");
  });

  it("the reply to 'that wine or the whole cellar?'", async () => {
    const before = [
      ...ABOUT_TIGNANELLO.slice(0, 2),
      { role: "user" as const, text: "Hoeveel heb ik nog?" },
      {
        role: "assistant" as const,
        text: "Bedoel je Antinori Tignanello 2018, of je hele kelder?",
      },
    ];
    const asked = { cards: [TIGNANELLO.vintageId], asked: true };
    const wine = await ask(
      { messages: [...before, { role: "user", text: "De Tignanello" }] },
      { kept: asked },
    );
    expect(wine.answer.stock?.wine?.vintageId).toBe(TIGNANELLO.vintageId);
    const cellar = await ask(
      { messages: [...before, { role: "user", text: "Mijn hele kelder" }] },
      { kept: asked, refs: [] },
    );
    expect(cellar.answer.stock).toBeUndefined();
    expect(cellar.asked[0]!.user).toContain("In the cellar: 13 bottles");
  });
});

describe("fifth review of #181: no need for other nouns; 'ja' and 'beide' ask again", () => {
  const discussed = (text: string): AskSommelier => ({
    messages: [...ABOUT_TIGNANELLO.slice(0, 2), { role: "user", text }],
  });

  it("days, cl, glasses, people, guests, courses: V1 as before, also on the first turn", async () => {
    for (const text of [
      "Hoeveel dagen van tevoren moet ik hem rechtop zetten?",
      "Hoeveel cl moet ik per glas schenken?",
      "How many glasses should I pour for each person?",
      "How many people should I invite?",
      "Hoeveel gasten moet ik uitnodigen?",
      "Hoeveel gangen moet ik maken voor 6 personen?",
    ]) {
      const later = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(later.answer.stock, text).toBeUndefined();
      expect(later.asked, text).toHaveLength(1);
      const first = await ask(
        { messages: [{ role: "user", text }] },
        { parts: PRODUCTION, kept: null },
      );
      expect(first.answer.stock, text).toBeUndefined();
      expect(first.asked, text).toHaveLength(1);
    }
  });

  it("'wat moet ik openen voor 6 personen?' is V1's advice with the 6 guests counted", async () => {
    const run = await ask(
      { messages: [{ role: "user", text: "Wat moet ik openen voor 6 personen?" }] },
      { parts: PRODUCTION, kept: null },
    );
    expect(run.answer.stock).toBeUndefined();
    expect(run.asked[0]!.user).toContain("- 6 people, a dinner.");
    expect(run.answer.quantity).toMatchObject({ guests: 6 });
  });

  it("the three needs of the last round still count the discussed wine", async () => {
    for (const text of [
      "Hoeveel flessen heb ik voor 6 personen?",
      "How many bottles should I open for 6 people?",
      "Hoeveel flessen moet ik openen voor 6 personen?",
    ]) {
      const run = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(run.answer.stock?.wine?.vintageId, text).toBe(TIGNANELLO.vintageId);
      expect(run.answer.stock?.need?.bottles, text).toBe(3);
    }
  });

  it("'ja' or 'beide' to 'that wine, or the whole cellar?' asks again", async () => {
    const before = [
      ...ABOUT_TIGNANELLO.slice(0, 2),
      { role: "user" as const, text: "Hoeveel heb ik nog?" },
      {
        role: "assistant" as const,
        text: "Bedoel je Antinori Tignanello 2018, of je hele kelder?",
      },
    ];
    for (const reply of ["Ja", "Beide"]) {
      const run = await ask(
        { messages: [...before, { role: "user", text: reply }] },
        { kept: { cards: [TIGNANELLO.vintageId], asked: true } },
      );
      expect(run.answer.stock, reply).toMatchObject({
        wine: null,
        candidates: [TIGNANELLO.vintageId],
        orWholeCellar: true,
      });
      expect(run.asked, reply).toHaveLength(0);
    }
  });
});

describe("sixth review of #181: snacks, carafes and glasses are not wine", () => {
  it("V1 answers them as before, with the guests where stated; the needs for wine still count it", async () => {
    const discussed = (text: string): AskSommelier => ({
      messages: [...ABOUT_TIGNANELLO.slice(0, 2), { role: "user", text }],
    });
    for (const text of [
      "Hoeveel hapjes heb ik nodig voor 6 personen?",
      "Hoeveel karaffen heb ik nodig?",
      "Hoeveel glazen heb ik nodig voor 6?",
    ]) {
      const run = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(run.answer.stock, text).toBeUndefined();
      expect(run.asked, text).toHaveLength(1);
    }
    for (const text of [
      "Hoeveel heb ik hiervan nodig voor 6?",
      "Is de Tignanello genoeg voor 6?",
    ]) {
      const run = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(run.answer.stock?.wine?.vintageId, text).toBe(TIGNANELLO.vintageId);
      expect(run.answer.stock?.need?.bottles, text).toBe(3);
    }
  });
});

describe("seventh review of #181: no totals for a need, whatever it names", () => {
  it("cellar words and kinds with a need: routed to the stock path, no totals, no 'Wines matching'", async () => {
    const discussed = (text: string): AskSommelier => ({
      messages: [...ABOUT_TIGNANELLO.slice(0, 2), { role: "user", text }],
    });
    const lower = await ask(discussed("heb ik genoeg tignanello voor 6"), {
      parts: PRODUCTION,
      kept: keptTignanello,
    });
    expect(lower.answer.stock?.wine?.vintageId).toBe(TIGNANELLO.vintageId);
    expect(lower.asked[0]!.user).not.toContain("In the cellar: 13 bottles");
    for (const text of [
      "Heb ik genoeg rode wijn voor 6 personen?",
      "Heb ik genoeg rood voor 6 personen?",
      "Hoeveel rode heb ik nodig voor 6?",
    ]) {
      const run = await ask(discussed(text), { parts: PRODUCTION, kept: keptTignanello });
      expect(run.answer.stock, text).toMatchObject({ wine: null, need: { guests: 6 } });
      expect(run.answer.stock?.candidates.length, text).toBeGreaterThan(1);
      expect(run.asked, text).toHaveLength(0);
    }
    const snacks = await ask(discussed("Hoeveel Hapjes heb ik nodig voor 6?"), {
      parts: PRODUCTION,
      kept: keptTignanello,
    });
    expect(snacks.answer.stock).toBeUndefined();
    expect(snacks.asked[0]!.user).not.toContain("In the cellar: 13 bottles");
  });
});

describe("eighth review of #181: the invariant over a generated matrix, through the service", () => {
  // The same cross product as packages/domain/src/sommelier-stock.fixtures.ts (not importable across packages).
  const heads = [
    "hoeveel",
    "hoeveel flessen",
    "how many",
    "how many bottles",
    "heb ik genoeg",
    "is … genoeg",
    "do I have enough",
  ];
  const objects = [
    "",
    "hiervan",
    "deze wijn",
    "this one",
    "tignanello",
    "Tignanello",
    "rode",
    "red",
    "Sassicaia",
  ];
  const verbs = [
    "heb ik",
    "moet ik openen",
    "heb ik nodig",
    "should I open",
    "do I need",
    "do I have",
  ];
  const tails = ["voor 6 personen", "for 6 people", "voor 6", "we zijn met 8", ""];
  const questions: Array<{ text: string; guarded: boolean }> = [];
  for (const head of heads)
    for (const object of objects)
      for (const verb of verbs)
        for (const tail of tails) {
          const start =
            head === "is … genoeg" ? `Is ${object || "dat"} genoeg` : `${head} ${object}`;
          const text = `${start} ${verb} ${tail}`.replace(/\s+/g, " ").trim() + "?";
          questions.push({
            text: text[0]!.toUpperCase() + text.slice(1),
            guarded:
              /genoeg|enough/.test(head) || /openen|open|nodig|need/.test(verb) || tail !== "",
          });
        }

  it("no prompt carries the cellar's totals for a question with people or a need word, with and without a wine discussed", async () => {
    expect(questions).toHaveLength(7 * 9 * 6 * 5);
    const leaks: string[] = [];
    for (const q of questions.filter((x) => x.guarded))
      for (const discussed of [true, false]) {
        const run = await ask(
          {
            messages: discussed
              ? [...ABOUT_TIGNANELLO.slice(0, 2), { role: "user", text: q.text }]
              : [{ role: "user", text: q.text }],
          },
          { parts: PRODUCTION, kept: discussed ? keptTignanello : null, refs: [] },
        );
        for (const call of run.asked)
          // The cellar's totals lines (a stock answer's own "In the cellar: N bottles of this wine" is not them).
          if (/- In the cellar: \d+ bottles of \d+ different wines|- By kind: /.test(call.user))
            leaks.push(`${discussed ? "discussed" : "first turn"}: ${q.text}`);
      }
    expect(leaks).toEqual([]);
  }, 180_000);

  it("the three leaks of the eighth review get the stock answer", async () => {
    const discussed = (text: string): AskSommelier => ({
      messages: [...ABOUT_TIGNANELLO.slice(0, 2), { role: "user", text }],
    });
    for (const text of [
      "Hoeveel flessen Tignanello moet ik openen voor 6 personen?",
      "Hoeveel Tignanello moet ik openen voor 6?",
    ])
      for (const request of [discussed(text), { messages: [{ role: "user" as const, text }] }]) {
        const run = await ask(request, { parts: PRODUCTION, kept: keptTignanello });
        expect(run.answer.stock, text).toMatchObject({
          wine: { vintageId: TIGNANELLO.vintageId },
          need: { guests: 6, bottles: 3 },
          enough: { verdict: "short" },
        });
      }
    const kind = await ask(discussed("Hoeveel flessen rode heb ik voor 6 personen?"), {
      parts: PRODUCTION,
      kept: keptTignanello,
    });
    expect(kind.answer.stock).toMatchObject({ wine: null, need: { guests: 6 } });
    expect(kind.asked).toHaveLength(0);
  });
});

describe("owner's NO-GO: the conclusion is the app's, in what the person sees", () => {
  const t = {
    nl: createTranslator({ locale: "nl", messages: nl, namespace: "sommelier" }),
    en: createTranslator({ locale: "en", messages: en, namespace: "sommelier" }),
  };
  /** What the screen shows: the answer's words, then the app's count under them. */
  const shown = (answer: SommelierAnswer, lang: "nl" | "en") =>
    [
      answer.text ?? "",
      ...(answer.stock ? stockLines(answer.stock, answer.bottles, t[lang] as never) : []),
    ].join("\n");
  const one = (count: number) =>
    wine(90, { producer: "Antinori", wineName: "Tignanello", count, reserved: null });
  const cases = [
    {
      verdict: "short",
      item: TIGNANELLO,
      cellar: CELLAR,
      wrong: [
        "Dat is ruim genoeg.",
        "You have plenty.",
        "Je komt niet tekort.",
        "You won't run out.",
      ],
      right: ["Je komt een fles tekort.", "Not enough, I'm afraid."],
    },
    {
      verdict: "exact",
      item: one(3),
      cellar: [one(3), ...CELLAR.slice(1)],
      wrong: ["Je komt tekort.", "More than enough.", "Ruim genoeg, je houdt er over."],
      right: ["Precies genoeg.", "Exactly enough."],
    },
    {
      verdict: "more",
      item: one(5),
      cellar: [one(5), ...CELLAR.slice(1)],
      wrong: ["Te weinig.", "Not enough.", "Precies genoeg, niet meer.", "Just enough."],
      right: ["Ruim genoeg.", "More than enough."],
    },
  ] as const;

  for (const c of cases)
    it(`verdict ${c.verdict}: a contradicting conclusion (NL, EN) is removed, a consistent one stays`, async () => {
      const kept = { cards: [c.item.vintageId], asked: false };
      const messages = (text: string): AskSommelier => ({
        messages: [
          { role: "user", text: "Vertel me over de Tignanello." },
          { role: "assistant", text: "De Tignanello 2018." },
          { role: "user", text },
        ],
      });
      for (const said of c.wrong) {
        const run = await ask(messages(REPORTED), {
          kept,
          cellar: [...c.cellar],
          model: `Voor 6 personen heb je ongeveer 3 flessen nodig. ${said}`,
        });
        expect(run.answer.stock?.enough?.verdict, said).toBe(c.verdict);
        expect(run.answer.text, said).toBe("Voor 6 personen heb je ongeveer 3 flessen nodig.");
        expect(shown(run.answer, "nl"), said).not.toContain(said);
      }
      for (const said of c.right) {
        const run = await ask(messages(REPORTED), { kept, cellar: [...c.cellar], model: said });
        expect(run.answer.text, said).toBe(said);
      }
    });

  it("the reported scenario with 'ruim genoeg' or 'you have plenty': only the app's '1 fles te weinig …' is seen", async () => {
    for (const said of [
      "Ruim genoeg: je hebt er genoeg voor 6 personen.",
      "You have plenty for 6 people.",
    ]) {
      const run = await ask({ messages: ABOUT_TIGNANELLO }, { kept: keptTignanello, model: said });
      const seen = shown(run.answer, "nl");
      expect(seen, said).toContain("1 fles te weinig: 2 vrij om te openen tegenover 3 nodig.");
      expect(seen.toLowerCase(), said).not.toContain("ruim genoeg");
      expect(seen.toLowerCase(), said).not.toContain("plenty");
      expect(run.answer.stock?.words, said).toBe("replaced");
    }
  });

  it("serving and pairing sentences that say 'genoeg' are not touched", async () => {
    for (const said of [
      "Twee uur decanteren is genoeg.",
      "Hij is koud genoeg.",
      "Er zit genoeg zuur in voor de vis.",
      "It has enough acidity for the lamb.",
      "An hour of air is enough.",
    ]) {
      const run = await ask({ messages: ABOUT_TIGNANELLO }, { kept: keptTignanello, model: said });
      expect(run.answer.text, said).toBe(said);
    }
  });
});

describe("tenth review of #181: a conclusion survives only when proven to agree (matrix on the shown text)", () => {
  const t = createTranslator({ locale: "nl", messages: nl, namespace: "sommelier" });
  const shownText = (answer: SommelierAnswer) =>
    [
      answer.text ?? "",
      ...(answer.stock ? stockLines(answer.stock, answer.bottles, t as never) : []),
    ].join("\n");
  type Said = "short" | "exact" | "plenty" | "enough" | "tight" | "unclear";
  /** About 40 conclusions, NL and EN, with the direction they say (negations and hedges included). */
  const CONCLUSIONS: Array<[string, Said]> = [
    ["Je hebt genoeg.", "enough"],
    ["Dat is ruim genoeg.", "plenty"],
    ["Ruim voldoende.", "plenty"],
    ["Meer dan genoeg.", "plenty"],
    ["Precies genoeg.", "exact"],
    ["Net genoeg.", "exact"],
    ["Je komt tekort.", "short"],
    ["Je komt niet tekort.", "enough"],
    ["Te weinig.", "short"],
    ["Niet genoeg.", "short"],
    ["Je raakt niet op.", "enough"],
    ["Je raakt op.", "short"],
    ["Je komt precies uit.", "exact"],
    ["Je hebt er meer dan nodig.", "plenty"],
    ["Je hebt er zat.", "plenty"],
    ["Je zit goed.", "enough"],
    ["Je houdt er over.", "plenty"],
    ["Het is krap.", "tight"],
    ["Dat lukt.", "enough"],
    ["Daar red je het mee.", "enough"],
    ["Waarschijnlijk genoeg.", "enough"],
    ["Misschien genoeg.", "unclear"],
    ["Niet ruim genoeg.", "unclear"],
    ["Je komt kort.", "short"],
    ["Bijna genoeg.", "short"],
    ["You have enough.", "enough"],
    ["You have plenty.", "plenty"],
    ["More than enough.", "plenty"],
    ["Just enough.", "exact"],
    ["Exactly enough.", "exact"],
    ["Not enough.", "short"],
    ["You'll run out.", "short"],
    ["You won't run out.", "enough"],
    ["You're covered.", "enough"],
    ["You're one bottle short.", "short"],
    ["You'll have some to spare.", "plenty"],
    ["There will be some left over.", "plenty"],
    ["That's more than you need.", "plenty"],
    ["You're fine.", "enough"],
    ["You should be fine.", "enough"],
    ["Maybe enough.", "unclear"],
    ["Too few bottles.", "short"],
    ["It's tight.", "tight"],
  ];
  const agrees = (said: Said, verdict: "short" | "exact" | "more") =>
    said !== "unclear" &&
    (verdict === "short"
      ? said === "short"
      : verdict === "exact"
        ? said === "exact" || said === "enough" || said === "tight"
        : said === "plenty" || said === "enough");
  const one = (count: number) =>
    wine(91, { producer: "Antinori", wineName: "Tignanello", count, reserved: null });
  const VERDICTS = [
    { verdict: "short", item: TIGNANELLO, cellar: CELLAR, bottles: 3 },
    { verdict: "exact", item: one(3), cellar: [one(3), ...CELLAR.slice(1)], bottles: 3 },
    { verdict: "more", item: one(5), cellar: [one(5), ...CELLAR.slice(1)], bottles: 5 },
  ] as const;
  const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);

  it("every conclusion × verdict × frame: contradicting or unclear never survives, a proven one does", async () => {
    expect(CONCLUSIONS.length).toBeGreaterThanOrEqual(40);
    const wrong: string[] = [];
    for (const v of VERDICTS)
      for (const [said, direction] of CONCLUSIONS)
        for (const framed of [false, true]) {
          const sentence = framed ? `Je hebt er ${v.bottles}, ${lower(said)}` : said;
          const run = await ask(
            {
              messages: [
                { role: "user", text: "Vertel me over de Tignanello." },
                { role: "assistant", text: "De Tignanello 2018." },
                { role: "user", text: REPORTED },
              ],
            },
            {
              kept: { cards: [v.item.vintageId], asked: false },
              cellar: [...v.cellar],
              model: sentence,
            },
          );
          expect(run.answer.stock?.enough?.verdict).toBe(v.verdict);
          const survived = shownText(run.answer).includes(sentence);
          if (survived !== agrees(direction, v.verdict))
            wrong.push(
              `${v.verdict} | ${direction} | ${survived ? "kept" : "removed"} | ${sentence}`,
            );
        }
    expect(wrong).toEqual([]);
  });

  it("the six wordings of the tenth review, in the reported scenario (short): none is shown", async () => {
    for (const said of [
      "Je raakt niet op.",
      "Je hebt er 3, dus je komt precies uit.",
      "Je hebt er meer dan nodig.",
      "Je hebt er zat.",
      "Je zit goed.",
      "You're covered.",
    ]) {
      const run = await ask({ messages: ABOUT_TIGNANELLO }, { kept: keptTignanello, model: said });
      const seen = shownText(run.answer);
      expect(seen, said).not.toContain(said);
      expect(seen, said).toContain("1 fles te weinig");
    }
  });

  it("serving and pairing sentences with these words are never removed, whatever the verdict", async () => {
    const SERVING = [
      "Hij is koud genoeg.",
      "Twee uur decanteren is genoeg.",
      "Er zit genoeg zuur in voor de vis.",
      "It has enough tannin for the steak.",
      "Laat hem lang genoeg ademen.",
      "Je hebt genoeg tijd om te decanteren.",
      "Een uur in de karaf is ruim genoeg.",
      "Een kwartier in de koelkast is genoeg.",
      "Ten minutes in the fridge is plenty.",
      "Give it enough air before you pour.",
      "De tannines zijn zacht genoeg.",
      "It pairs well enough with lamb.",
      "Hij komt uit Toscane.",
      "Ik heb het over de Tignanello.",
      "Serveer op 16 graden, dat is koel genoeg.",
    ];
    const removed: string[] = [];
    for (const v of VERDICTS)
      for (const sentence of SERVING) {
        const run = await ask(
          { messages: ABOUT_TIGNANELLO },
          {
            kept: { cards: [v.item.vintageId], asked: false },
            cellar: [...v.cellar],
            model: sentence,
          },
        );
        if (run.answer.text !== sentence) removed.push(`${v.verdict}: ${sentence}`);
      }
    expect(removed).toEqual([]);
  });
});
