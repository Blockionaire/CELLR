import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import {
  parseSommelierParts,
  type AskSommelier,
  type CellarItem,
  type SavedSommelierConversation,
  type SommelierAnswer,
} from "@cellr/domain";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { whyQuestion } from "@/features/sommelier/interactive/answer-actions";
import type { GenerateObjectRequest, LlmProvider } from "@/server/ai/types";
import { createSommelierChatService } from "./conversation";
import { createSommelierService } from "./service";
import type { SommelierConversationRepository } from "./types";

/**
 * "WAAROM DEZE WIJN?" (Sommelier Interactive UX 1.0, blueprint §4.5), through the services as the screen asks it: the
 * action sends an ordinary question whose words name the wine, in the kept conversation. It costs exactly one model
 * request, whose question names that wine (producer, wine, vintage); nothing else resolves it. And it does not break
 * PR #181's wine resolution: a stock follow-up after it still counts the wine the person asked about.
 */

const NOW = new Date("2026-12-01T12:00:00Z");
const wine = (n: number, over: Partial<CellarItem>): CellarItem => ({
  vintageId: `${(0x600000 + n).toString(16)}ee-0000-4000-8000-000000000000`,
  wineId: `w${n}`,
  producer: `Producer ${n}`,
  wineName: `Wine ${n}`,
  type: "red",
  year: 2018,
  region: "Tuscany",
  countryCode: "IT",
  count: 4,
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
const TIGNANELLO = wine(1, { producer: "Antinori", wineName: "Tignanello", count: 6 });
// Two vintages of one wine: only the vintage the question names may be counted.
const MUSAR_2015 = wine(2, { producer: "Château Musar", wineName: "Rouge", year: 2015, count: 5 });
const MUSAR_2016 = wine(3, { producer: "Château Musar", wineName: "Rouge", year: 2016, count: 2 });
const CHABLIS = wine(4, { producer: "William Fèvre", wineName: "Chablis", type: "white" });
const CELLAR = [TIGNANELLO, MUSAR_2015, MUSAR_2016, CHABLIS];
const ref = (i: CellarItem) => i.vintageId.replace(/-/g, "").slice(0, 6);

const t = {
  nl: createTranslator({ locale: "nl", messages: nl, namespace: "sommelier" }),
  en: createTranslator({ locale: "en", messages: en, namespace: "sommelier" }),
};

/**
 * A person's kept conversation, as the database keeps it (in memory), with the sommelier and its chat service as the
 * server wires them (the switch `sommelier_interactive` on, production's parts). The fake model answers each question
 * with the refs given for it, and every request it gets is kept.
 */
function conversation(locale: "nl" | "en", refsFor: (question: string) => string[]) {
  const asked: GenerateObjectRequest<unknown>[] = [];
  const kept: SavedSommelierConversation = {
    id: "c1",
    lastActivityAt: NOW.toISOString(),
    messages: [],
  };
  const llm: LlmProvider = {
    async generateObject<T>(req: GenerateObjectRequest<T>) {
      asked.push(req as GenerateObjectRequest<unknown>);
      const question = req.user.split("Question: ").pop()!;
      return {
        ok: true as const,
        value: req.parse({
          answer: `About: ${question}`,
          bottle_refs: refsFor(question),
          verdict: "match",
          buy: [],
          used_taste: false,
        }),
        usage: { model: "chat-model", tokensIn: 600, tokensOut: 80, latencyMs: 900 },
      };
    },
  };
  const sommelier = createSommelierService({
    cellar: async () => ({ items: CELLAR, bottleCount: CELLAR.reduce((s, i) => s + i.count, 0) }),
    storage: async () => [],
    racks: async () => ({ units: [], unplaced: [] }),
    tonight: async (r) => ({ dish: r.dish, occasion: r.occasion, picks: [], considered: 0 }),
    llm,
    parts: parseSommelierParts("annotate,quantities"),
    interactive: true,
    profiles: async () => new Map(),
    now: () => NOW,
    spend: async () => {},
    householdId: async () => "h1",
    locale: async () => locale,
    recordUsage: async () => {},
  });
  const repo: SommelierConversationRepository = {
    current: async (householdId) => (householdId === "h1" ? structuredClone(kept) : null),
    findExchange: async () => null,
    clear: async () => {},
    rate: async () => null,
  };
  let n = 0;
  const chat = createSommelierChatService({
    ask: (request, observe, context) => sommelier.ask(request, observe, context),
    repo,
    record: async (entry) => {
      n++;
      kept.messages.push(
        { id: `q${n}`, role: "user", text: entry.question },
        { id: `a${n}`, role: "assistant", rating: null, answer: entry.answer },
      );
      return { conversationId: "c1", messageId: `a${n}`, replayed: false, answer: null };
    },
    userId: "u1",
    householdId: async () => "h1",
  });
  // What the screen sends: the conversation so far as words, then the new question, with a new id.
  const history: AskSommelier["messages"] = [];
  const ask = async (text: string): Promise<SommelierAnswer> => {
    history.push({ role: "user", text });
    const answer = await chat.ask({
      messages: [...history],
      questionId: `6f9619ff-8b86-4011-b42d-00c04fc96${String(100 + n).padStart(3, "0")}`,
    });
    history.push({ role: "assistant", text: answer.text ?? "" });
    return answer;
  };
  return { ask, asked };
}

describe.each([
  ["nl", "Wat drinken we bij lamsbout?", "Heb ik genoeg voor 8 personen?"],
  ["en", "What goes with roast lamb?", "Do I have enough for 8 people?"],
] as const)("in %s", (locale, pairing, enough) => {
  // The pairing answer's three cards; the person asks "why?" about the second.
  const cards = (q: string) =>
    q.startsWith(pairing) ? [ref(TIGNANELLO), ref(MUSAR_2016), ref(CHABLIS)] : [];

  it.each([
    ["its answer points at no card", (q: string) => cards(q)],
    [
      "its answer points at that wine",
      (q: string) => (q.startsWith(pairing) ? cards(q) : [ref(MUSAR_2016)]),
    ],
  ])(
    "'why this wine?' is one model request naming the wine; a stock follow-up still counts that wine (%s)",
    async (_, refsFor) => {
      const { ask, asked } = conversation(locale, refsFor);
      const first = await ask(pairing);
      expect(first.source).toBe("ai");
      expect(first.bottles.map((b) => b.vintageId)).toEqual(
        [TIGNANELLO, MUSAR_2016, CHABLIS].map((i) => i.vintageId),
      );
      // The answer carries the part, so the card offers the action.
      expect(first.interactive?.wines.map((w) => w.vintageId)).toContain(MUSAR_2016.vintageId);
      expect(asked).toHaveLength(1);

      // The tap: the action's own words, through the ordinary way of asking.
      const why = whyQuestion(first.bottles[1]!, t[locale]);
      expect(why).toBe(
        locale === "nl"
          ? "Waarom raad je de Château Musar Rouge 2016 aan?"
          : "Why do you recommend the Château Musar Rouge 2016?",
      );
      const answer = await ask(why);
      expect(answer.source).toBe("ai");
      // Exactly one more model request, and its question (the last user message) names that wine.
      expect(asked).toHaveLength(2);
      const question = asked[1]!.user.split("\nQuestion: ").pop()!;
      expect(question).toBe(why);
      for (const word of ["Château Musar", "Rouge", "2016"]) expect(question).toContain(word);
      // The conversation before it went along as it always does.
      expect(asked[1]!.user).toContain(`Person: ${pairing}`);

      // PR #181: a stock follow-up after it counts the wine asked about (its vintage, not the other one), from
      // the kept conversation, counted in code with no model call.
      const stock = await ask(enough);
      expect(asked).toHaveLength(2);
      expect(stock.stock?.wine?.vintageId).toBe(MUSAR_2016.vintageId);
      expect(stock.stock?.wine?.bottles).toBe(2);
      expect(stock.stock?.need?.guests).toBe(8);
    },
  );
});
