import { describe, expect, it } from "vitest";
import { parseSommelierParts, type CellarItem } from "@cellr/domain";
import type { GenerateObjectRequest, LlmProvider } from "@/server/ai/types";
import { createSommelierService } from "./service";

/**
 * BOTTLES FOR THE GUESTS, BY BOTTLE SIZE (pre-beta review). The cellar's cards carry their bottle sizes when they are
 * not all 75 cl; the count for the guests reads them, so six half bottles are not six bottles for twelve people and
 * three magnums are enough.
 */

const NOW = new Date("2026-11-23T12:00:00Z");

const wine = (n: number, over: Partial<CellarItem>): CellarItem => ({
  vintageId: `${(0x300000 + n).toString(16)}cc-0000-4000-8000-000000000000`,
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

const ref = (i: CellarItem) => i.vintageId.replace(/-/g, "").slice(0, 6);

async function ask(items: CellarItem[], text: string) {
  const llm: LlmProvider = {
    async generateObject<T>(request: GenerateObjectRequest<T>) {
      const usage = { model: "chat-model", tokensIn: 600, tokensOut: 80, latencyMs: 900 };
      return {
        ok: true as const,
        value: request.parse({
          answer: `Open the ${items[0]!.wineName}, or the ${items[1]!.wineName}.`,
          bottle_refs: items.map(ref),
          verdict: "match",
          buy: [],
          used_taste: false,
        }),
        usage,
      };
    },
  };
  const service = createSommelierService({
    cellar: async () => ({ items, bottleCount: items.reduce((s, i) => s + i.count, 0) }),
    storage: async () => [],
    racks: async () => ({ units: [], unplaced: [] }),
    tonight: async (request) => ({
      dish: request.dish,
      occasion: request.occasion,
      picks: [],
      considered: items.length,
    }),
    llm,
    parts: parseSommelierParts("quantities"),
    profiles: async () => new Map(),
    now: () => NOW,
    spend: async () => {},
    householdId: async () => "h1",
    locale: async () => "en",
    recordUsage: async () => {},
  });
  return service.ask({ messages: [{ role: "user", text }] });
}

describe("bottles for the guests, by bottle size", () => {
  it("12 guests: six half bottles are short, three magnums are enough, 75 cl counts as before", async () => {
    const halves = wine(1, { count: 6, formats: [{ ml: 375, count: 6 }] });
    const magnums = wine(2, { count: 3, formats: [{ ml: 1500, count: 3 }] });
    const standard = wine(3, {
      count: 6,
      reserved: { count: 2, title: "Anniversary", on: null } as never,
    });
    const answer = await ask(
      [halves, magnums, standard],
      "We are 12 for dinner. What goes with roast lamb?",
    );
    expect(answer.quantity).toMatchObject({ guests: 12, mode: "alternatives", needed: 6 });
    expect(answer.quantity?.wines).toEqual([
      { vintageId: halves.vintageId, needed: 6, available: 3, short: 3 },
      { vintageId: magnums.vintageId, needed: 6, available: 6, short: 0 },
      { vintageId: standard.vintageId, needed: 6, available: 4, short: 2 },
    ]);
  });
});
