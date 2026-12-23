import { describe, expect, it } from "vitest";
import { parseSommelierParts, type CellarItem, type SommelierAnswer } from "@cellr/domain";
import { createOpenAiProvider } from "@/server/ai/openai";
import type { AiUsage, GenerateObjectRequest, LlmProvider } from "@/server/ai/types";
import { createSommelierIntelligence } from "./intelligence";
import { createSommelierFallback, type FallbackInput } from "./parts/fallback";
import {
  createSommelierService,
  MIN_MODEL_MS,
  NO_MODEL_RESERVE_MS,
  PLAIN_RESERVE_MS,
  SOMMELIER_MODEL_TIMEOUT_MS,
  SOMMELIER_REQUEST_BUDGET_MS,
} from "./service";

/**
 * ONE DEADLINE PER SOMMELIER REQUEST. The reads, the model's attempts (the repair included) and the answer without
 * the model all take from one budget that starts when the question does, so a slow model ends in the fallback's or
 * the plain answer well before the route's limit, never in a function stopped mid-way. Time here is a fake clock
 * that the fakes move forward: nothing sleeps. The real provider (openai.ts) is used, with a fake fetch, so the
 * repair's own check of the deadline is part of what is tested.
 */

const NOW = new Date("2026-11-23T12:00:00Z");
const S = 1_000;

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

const cellar = (): CellarItem[] => [
  wine(1, { producer: "Antinori", wineName: "Tignanello", count: 6 }),
  wine(2, {
    producer: "Château Margaux",
    wineName: "Pavillon Rouge",
    year: 2015,
    region: "Bordeaux",
    countryCode: "FR",
    count: 3,
  }),
  wine(3, {
    producer: "William Fèvre",
    wineName: "Chablis",
    type: "white",
    year: 2021,
    region: "Burgundy",
    countryCode: "FR",
  }),
];
const ref = (i: CellarItem) => i.vintageId.replace(/-/g, "").slice(0, 6);

const env = {
  apiKey: "sk-test-not-a-key",
  baseUrl: "https://ai.example/v1",
  visionModel: "vision-model",
  chatModel: "chat-model",
  adviceModel: "chat-model",
  reasoningEffort: "none" as const,
};

const reply = (content: unknown) =>
  new Response(
    JSON.stringify({
      choices: [
        { message: { content: typeof content === "string" ? content : JSON.stringify(content) } },
      ],
      usage: { prompt_tokens: 900, completion_tokens: 60 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );

const timedOut = () =>
  Object.assign(new Error("The operation was aborted"), { name: "TimeoutError" });

/**
 * What the model does on one attempt: take this long and answer (`valid`, `invalid`), or hang until its timeout
 * fires (`hangs`: the clock moves on by exactly the wait the provider gave the attempt).
 */
type Attempt = { takes?: number; answer: "valid" | "invalid" } | "hangs";

function world(
  options: {
    attempts?: Attempt[];
    /** How long the cellar read takes. */
    readTakes?: number;
    fallback?: boolean;
  } = {},
) {
  const items = cellar();
  const clock = { t: 0 };
  const usage: Array<{ status: string; usage: AiUsage }> = [];
  const requests: GenerateObjectRequest<unknown>[] = [];
  const fallbackInputs: FallbackInput[] = [];
  const attempts = [...(options.attempts ?? [{ takes: 3 * S, answer: "valid" }])];
  let fetched = 0;
  const valid = {
    answer: "Open the Pavillon Rouge with the lamb.",
    bottle_refs: [ref(items[1]!)],
    verdict: "match",
    buy: [],
    used_taste: false,
  };
  const provider = createOpenAiProvider(
    env,
    (async () => {
      fetched += 1;
      const attempt = attempts.shift();
      if (!attempt) throw new Error("no more attempts");
      if (attempt === "hangs") {
        // The abort fires when the attempt's wait is over: what the deadline left it, at most its own timeout.
        const request = requests.at(-1)!;
        clock.t += Math.min(request.timeoutMs, request.timeLeftMs?.() ?? Infinity);
        throw timedOut();
      }
      clock.t += attempt.takes ?? 0;
      return reply(attempt.answer === "valid" ? valid : "not json");
    }) as unknown as typeof fetch,
    async () => true,
  ); // every attempt allowed: the deadline is what is tested
  const llm: LlmProvider = {
    generateObject<T>(request: GenerateObjectRequest<T>) {
      requests.push(request as GenerateObjectRequest<unknown>);
      return provider.generateObject(request);
    },
  };
  const engines = createSommelierFallback({
    intelligence: createSommelierIntelligence({
      cellar: async () => ({ items, bottleCount: items.length }),
      profiles: async () => new Map(),
      taste: async () => null,
      offers: null,
      buying: false,
      now: () => NOW,
    }),
    spend: async () => {},
  });
  const service = createSommelierService({
    cellar: async () => {
      clock.t += options.readTakes ?? 0;
      return { items, bottleCount: items.reduce((s, i) => s + i.count, 0) } as never;
    },
    storage: async () => [],
    racks: async () => ({ units: [], unplaced: [] }),
    tonight: async (request) => ({
      dish: request.dish,
      occasion: request.occasion,
      picks: items.slice(0, 2).map((i, idx) => ({
        slot: (["best", "alternative"] as const)[idx]!,
        match: "good" as const,
        reasons: [],
        vintageId: i.vintageId,
        bottleId: `b${idx}`,
        producer: i.producer,
        wineName: i.wineName,
        type: i.type,
        year: i.year,
        region: i.region,
        countryCode: i.countryCode,
        count: i.count,
        place: null,
        drinkPhase: i.drink.phase,
      })),
      considered: items.length,
    }),
    llm,
    ...(options.fallback
      ? {
          parts: parseSommelierParts("fallback"),
          fallback: async (input: FallbackInput) => {
            fallbackInputs.push(input);
            return engines(input);
          },
        }
      : {}),
    now: () => NOW,
    clockMs: () => clock.t,
    spend: async () => {},
    householdId: async () => "h1",
    locale: async () => "en",
    recordUsage: async ({ status, usage: used }) => {
      usage.push({ status, usage: used });
    },
  });
  const ask = (text = "What goes with roast lamb?"): Promise<SommelierAnswer> =>
    service.ask({ messages: [{ role: "user", text }] });
  return { ask, clock, usage, requests, fallbackInputs, fetched: () => fetched };
}

describe("the request's budget", () => {
  it("leaves the no-model path its reserve and the model a full attempt, within the budget", () => {
    expect(NO_MODEL_RESERVE_MS).toBeGreaterThan(PLAIN_RESERVE_MS);
    expect(SOMMELIER_MODEL_TIMEOUT_MS + NO_MODEL_RESERVE_MS).toBeLessThan(
      SOMMELIER_REQUEST_BUDGET_MS,
    );
    expect(MIN_MODEL_MS).toBeGreaterThan(0);
  });
});

describe("a model that answers in time: as before", () => {
  it("one attempt with its own 30-second timeout, the model's answer, one usage record", async () => {
    const w = world();
    const answer = await w.ask();
    expect(answer).toMatchObject({ source: "ai", reason: null });
    expect(w.requests).toHaveLength(1);
    expect(w.requests[0]!.timeoutMs).toBe(SOMMELIER_MODEL_TIMEOUT_MS);
    expect(w.fetched()).toBe(1);
    expect(w.usage.map((u) => u.status)).toEqual(["ok"]);
  });

  it("an invalid first answer with time to spare is still repaired", async () => {
    const w = world({
      attempts: [
        { takes: 8 * S, answer: "invalid" },
        { takes: 8 * S, answer: "valid" },
      ],
    });
    expect(await w.ask()).toMatchObject({ source: "ai" });
    expect(w.fetched()).toBe(2);
    expect(w.usage).toHaveLength(1);
    expect(w.usage[0]).toMatchObject({ status: "ok", usage: { tokensIn: 1800, tokensOut: 120 } });
  });
});

describe("when time runs short: always an answer, well before the route's limit", () => {
  it("(a) a slow, invalid first answer: no repair, the plain answer, and the attempt's usage recorded", async () => {
    // 41 s for the first attempt leaves 50 − 41 − 5 = 4 s for the model: too little for a repair.
    const w = world({ attempts: [{ takes: 41 * S, answer: "invalid" }] });
    const answer = await w.ask();
    expect(answer).toMatchObject({ source: "basic", basic: "pairing", reason: "ai-down" });
    expect(answer.bottles.length).toBeGreaterThan(0);
    expect(w.fetched()).toBe(1);
    expect(w.clock.t).toBeLessThanOrEqual(SOMMELIER_REQUEST_BUDGET_MS);
    // (c) the attempt that was made is recorded, with its tokens.
    expect(w.usage).toEqual([
      {
        status: "invalid_output",
        usage: expect.objectContaining({ tokensIn: 900, tokensOut: 60, reported: true }),
      },
    ]);
  });

  it("(a) with the fallback part on: the engines answer, with what the deadline leaves them", async () => {
    const w = world({ attempts: [{ takes: 41 * S, answer: "invalid" }], fallback: true });
    const answer = await w.ask();
    expect(answer).toMatchObject({ source: "basic", reason: "ai-down" });
    expect(answer.plan).toBeDefined();
    expect(w.fetched()).toBe(1);
    expect(w.fallbackInputs).toHaveLength(1);
    // 50 − 41 = 9 s left, less the plain answer's own 3 s.
    expect(w.fallbackInputs[0]!.timeLeftMs).toBe(
      SOMMELIER_REQUEST_BUDGET_MS - 41 * S - PLAIN_RESERVE_MS,
    );
    expect(w.usage.map((u) => u.status)).toEqual(["invalid_output"]);
  });

  it("(b) both attempts would run out: the repair waits only what is left, then the plain answer", async () => {
    // First attempt: 20 s, invalid. The repair may wait 50 − 20 − 5 = 25 s (not its own 30), and hangs.
    const w = world({ attempts: [{ takes: 20 * S, answer: "invalid" }, "hangs"] });
    const answer = await w.ask();
    expect(answer).toMatchObject({ source: "basic", reason: "ai-down" });
    expect(w.fetched()).toBe(2);
    expect(w.clock.t).toBe(SOMMELIER_REQUEST_BUDGET_MS - NO_MODEL_RESERVE_MS);
    // (c) one record for the call: its cost is unknown (the repair never came back), never lost.
    expect(w.usage).toEqual([
      {
        status: "timeout",
        usage: expect.objectContaining({ tokensIn: 900, reported: false }),
      },
    ]);
  });

  it("(b) the same with the fallback part on: the engines answer, and the request still ends in time", async () => {
    const w = world({ attempts: [{ takes: 20 * S, answer: "invalid" }, "hangs"], fallback: true });
    const answer = await w.ask();
    expect(answer).toMatchObject({ source: "basic", reason: "ai-down" });
    expect(answer.plan).toBeDefined();
    expect(w.clock.t).toBeLessThanOrEqual(SOMMELIER_REQUEST_BUDGET_MS - NO_MODEL_RESERVE_MS);
    expect(w.fallbackInputs[0]!.timeLeftMs).toBe(NO_MODEL_RESERVE_MS - PLAIN_RESERVE_MS);
  });

  it("slow reads shorten the model's wait: it gets what is left, less the reserve", async () => {
    const w = world({ readTakes: 20 * S, attempts: ["hangs"] });
    const answer = await w.ask();
    expect(answer).toMatchObject({ source: "basic", reason: "ai-down" });
    expect(w.requests[0]!.timeoutMs).toBe(
      SOMMELIER_REQUEST_BUDGET_MS - 20 * S - NO_MODEL_RESERVE_MS,
    );
    expect(w.clock.t).toBe(SOMMELIER_REQUEST_BUDGET_MS - NO_MODEL_RESERVE_MS);
    expect(w.usage.map((u) => u.status)).toEqual(["timeout"]);
  });

  it("reads that leave the model too little: it is not asked, nothing is recorded, the plain answer comes", async () => {
    const readTakes = SOMMELIER_REQUEST_BUDGET_MS - NO_MODEL_RESERVE_MS - MIN_MODEL_MS + 1;
    const w = world({ readTakes });
    const answer = await w.ask();
    expect(answer).toMatchObject({ source: "basic", reason: "ai-down" });
    expect(w.requests).toHaveLength(0);
    expect(w.fetched()).toBe(0);
    expect(w.usage).toEqual([]);
    expect(w.clock.t).toBe(readTakes);
  });

  it("a first attempt that hangs is cut at its own 30 s; the answer is the plain one", async () => {
    const w = world({ attempts: ["hangs"] });
    expect(await w.ask()).toMatchObject({ source: "basic", reason: "ai-down" });
    expect(w.clock.t).toBe(SOMMELIER_MODEL_TIMEOUT_MS);
    expect(w.fetched()).toBe(1);
    expect(w.usage.map((u) => u.status)).toEqual(["timeout"]);
  });
});
