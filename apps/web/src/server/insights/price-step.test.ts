import {
  AI_SHARE_USED,
  DomainError,
  PRICE_ROUND_WINES,
  type PriceGapBottle,
  type Valuation,
  type VintageDetail,
} from "@cellr/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { valuationQuestion } from "@/server/ai/prompts/valuation";
import { getLlmProvider, type AiResult, type LlmProvider } from "@/server/ai";
import { recordAiUsage } from "@/server/privileged/ai-usage";
import {
  lookUpEstimateUsdMicro,
  readPriceMonth,
  type PriceMonth,
} from "@/server/privileged/price-month";
import { LIMITS } from "@/server/ratelimit/service";
import { createInsightsService, type InsightsDeps } from "./service";
import { memorySpendClaims } from "./spend-claims.testkit";
import type { InsightsRepository, StoredPriceMiss } from "./types";

vi.mock("server-only", () => ({}));
// only "both limits at once" below reaches these two: the paid provider, and the database behind the budget
const paid = vi.hoisted(() => ({ generateObject: vi.fn() }));
const database = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/server/ai/openai", () => ({ createOpenAiProvider: () => paid }));
vi.mock("@/server/privileged/client", () => ({ createServiceClient: () => database.client }));

const NOW = new Date("2026-12-28T12:00:00Z");
const DAY = 86_400_000;
const usage = {
  model: "test-model",
  tokensIn: 10,
  tokensOut: 20,
  latencyMs: 5,
  webSearchCalls: 1,
};
const page = "https://shop.example/w";
const offer = (over: object = {}) => ({
  name: "Shop",
  url: page,
  price: 40,
  vintage: 2015,
  bottle_ml: 750,
  same_wine: true,
  ...over,
});
const found = (sources = [offer()]): AiResult<unknown> => ({
  ok: true,
  value: { low: 40, high: 40, basis: "One shop.", sources },
  usage,
  consulted: [page],
});
const failed = (kind: "timeout" | "budget" | "consent"): AiResult<unknown> => ({
  ok: false,
  kind,
  usage: { ...usage, ...(kind === "timeout" ? {} : { notSent: true }) },
});

/** A household with a wine per id, of which the values that are kept are really kept. */
function household(options: {
  stock?: PriceGapBottle[];
  answer?: AiResult<unknown>;
  month?: PriceMonth | (() => Promise<PriceMonth>);
  over?: Partial<InsightsDeps>;
}) {
  const values = new Map<string, Valuation[]>();
  const own = new Set<string>();
  const misses = new Map<string, StoredPriceMiss>();
  const stock = options.stock ?? [{ vintageId: "v1", type: "red", year: 2015 }];
  const unsureOf = (v: Valuation) => v.sources.every((s) => s.sizeUnknown);
  const repo = {
    getInsight: async () => ({ row: null }),
    listValuations: async (_h: string, id: string) => values.get(id) ?? [],
    addValuation: async (_h: string, id: string, v: Omit<Valuation, "valuedAt">) => {
      values.set(id, [...(values.get(id) ?? []), { ...v, valuedAt: NOW.toISOString() }]);
      return true;
    },
    getPriceMiss: async (_h: string, id: string) => misses.get(id) ?? null,
    savePriceMiss: vi.fn(
      async (_h: string, id: string, miss: Omit<StoredPriceMiss, "lookedUpAt">) => {
        misses.set(id, { ...miss, lookedUpAt: NOW.toISOString() });
        return true;
      },
    ),
    listPriced: vi.fn(async () => ({
      missed: [...misses].map(([vintageId, m]) => ({ vintageId, ...m })),
      valued: [
        ...own,
        ...[...values].filter(([, all]) => !all.every(unsureOf)).map(([vintageId]) => vintageId),
      ],
      unsure: [...values]
        .filter(([, all]) => all.some(unsureOf))
        .map(([vintageId, all]) => ({ vintageId, valuedAt: all.at(-1)!.valuedAt })),
    })),
  } as unknown as InsightsRepository;
  const llm: LlmProvider = {
    generateObject: vi.fn(async (req) => {
      const answer = options.answer ?? found();
      return answer.ok ? { ...answer, value: req.parse(answer.value) } : answer;
    }) as LlmProvider["generateObject"],
  };
  const spend = vi.fn(async () => {});
  const month = options.month ?? { kind: "room" };
  const service = createInsightsService({
    repo,
    household: async () => ({ id: "h1", currency: "EUR" }),
    vintage: async (vintageId) =>
      ({
        vintageId,
        year: 2015,
        wine: { producer: "P", name: "W", region: null, countryCode: "FR" },
      }) as unknown as VintageDetail,
    locale: async () => "nl",
    llm,
    spendClaims: memorySpendClaims().claims,
    spend: async () => {},
    spendValuation: spend,
    priceMonth: typeof month === "function" ? month : async () => month,
    stock: async () => stock,
    now: () => NOW,
    recordUsage: async () => {},
    ...options.over,
  });
  return { service, values, own, misses, llm, spend, repo };
}

describe("which wines have no price", () => {
  it("one per wine and year, without those that have a value or the household's own", async () => {
    const h = household({
      stock: ["v1", "v1", "v2", "v3"].map((vintageId) => ({ vintageId, type: "red", year: 2015 })),
    });
    h.own.add("v2");
    await h.service.priceStep("v3");
    expect(await h.service.priceGaps()).toEqual({
      householdId: "h1",
      offered: true,
      monthDoneUntil: null,
      wines: [{ vintageId: "v1", bottles: 2 }],
      withoutYear: 0,
      otherSize: 0,
      resting: [],
    });
  });

  it("not one the household found no price for in two weeks, whoever looked", async () => {
    const h = household({ answer: found([offer({ same_wine: false })]) });
    expect(await h.service.priceStep("v1")).toEqual({ result: "none" });
    const rest = [{ vintageId: "v1", after: "none" }];
    expect(await h.service.priceGaps()).toMatchObject({ wines: [], resting: rest });
    // Another device, another member: nothing is paid for.
    expect(await h.service.priceStep("v1")).toEqual({ result: "known" });
    expect(h.llm.generateObject).toHaveBeenCalledTimes(1);
    const old = (days: number) =>
      h.misses.set("v1", {
        ...h.misses.get("v1")!,
        lookedUpAt: new Date(NOW.getTime() - days * DAY).toISOString(),
      });
    old(13.9);
    expect(await h.service.priceGaps()).toMatchObject({ wines: [], resting: rest });
    old(14.1);
    expect(await h.service.priceGaps()).toMatchObject({
      wines: [{ vintageId: "v1", bottles: 1 }],
      resting: [],
    });
  });

  it("not one whose look-up gave no answer, for a day; its own page may ask again, and says nothing of it", async () => {
    const h = household({ answer: failed("timeout") });
    expect(await h.service.priceStep("v1")).toEqual({ result: "failed" });
    const rest = [{ vintageId: "v1", after: "open" }];
    expect(await h.service.priceGaps()).toMatchObject({ wines: [], resting: rest });
    expect(await h.service.priceStep("v1")).toEqual({ result: "known" });
    expect(await h.service.get("v1")).toMatchObject({ priceMiss: null, nextValuationAt: null });
    expect(h.llm.generateObject).toHaveBeenCalledTimes(1);
    for (const options of [{}, { automatic: true }])
      await expect(h.service.valuate("v1", options)).rejects.toMatchObject({
        code: "AI_UNAVAILABLE",
      });
    expect(h.llm.generateObject).toHaveBeenCalledTimes(3);
    h.misses.set("v1", {
      ...h.misses.get("v1")!,
      lookedUpAt: new Date(NOW.getTime() - DAY).toISOString(),
    });
    expect((await h.service.priceGaps()).wines).toHaveLength(1);
  });

  it("no answer does not take the place of what other vintages cost, which the wine's page still shows", async () => {
    const h = household({ answer: failed("timeout") });
    const otherVintages = {
      cents: 1800,
      currency: "EUR",
      fromYear: 2018,
      toYear: 2019,
      sources: [{ name: "Shop", url: page }],
    };
    // Found by a real look-up of this wine, longer ago than the two weeks.
    const question = valuationQuestion({
      producer: "P",
      wine: "W",
      year: 2015,
      region: null,
      country: "FR",
      currency: "EUR",
    });
    const lookedUpAt = new Date(NOW.getTime() - 20 * DAY).toISOString();
    h.misses.set("v1", { question, lookedUpAt, otherVintages });
    expect(await h.service.priceStep("v1")).toEqual({ result: "failed" });
    expect(h.repo.savePriceMiss).not.toHaveBeenCalled();
    expect((await h.service.get("v1")).priceMiss).toEqual({ lookedUpAt, otherVintages });
    // Without such a hint, or once the wine was corrected and it is not shown any more, the day's rest goes first.
    for (const old of [
      { question, otherVintages: null },
      { question: "another", otherVintages },
    ]) {
      h.misses.set("v1", { ...old, lookedUpAt });
      expect(await h.service.priceStep("v1")).toEqual({ result: "failed" });
      expect((await h.service.priceGaps()).resting).toEqual([{ vintageId: "v1", after: "open" }]);
    }
  });

  it("one that was refused before anything was sent does not rest", async () => {
    for (const kind of ["budget", "consent"] as const) {
      const h = household({ answer: failed(kind) });
      expect(await h.service.priceStep("v1")).toMatchObject({ result: "stop", why: kind });
      expect(h.repo.savePriceMiss).not.toHaveBeenCalled();
      expect((await h.service.priceGaps()).wines).toHaveLength(1);
    }
  });

  it("is seen by a round that had read the list before the other one looked", async () => {
    const h = household({});
    vi.mocked(h.repo.listPriced).mockResolvedValueOnce({ valued: [], unsure: [], missed: [] });
    h.misses.set("v1", { question: "q", lookedUpAt: NOW.toISOString(), otherVintages: null });
    expect(await h.service.priceStep("v1")).toEqual({ result: "known" });
    expect(h.llm.generateObject).not.toHaveBeenCalled();
  });

  it("not one whose last look-up found a price of an unknown bottle size, for a month", async () => {
    const h = household({});
    const old = (days: number) =>
      h.values.set("v1", [
        {
          lowCents: 1,
          highCents: 1,
          currency: "EUR",
          basis: "",
          sources: [{ name: "Shop", url: page, sizeUnknown: true }],
          valuedAt: new Date(NOW.getTime() - days * DAY).toISOString(),
        },
      ]);
    old(29);
    expect((await h.service.priceGaps()).wines).toEqual([]);
    old(31);
    expect((await h.service.priceGaps()).wines).toHaveLength(1);
  });

  it.each([
    ["no bound for the month", { month: { kind: "unset" } as const }],
    ["no AI", { over: { llm: null } }],
    [
      "nothing that knows the month",
      { over: { priceMonth: undefined } as unknown as Partial<InsightsDeps> },
    ],
  ])("nothing is offered with %s, and a request pays for nothing", async (_, options) => {
    const h = household(options);
    expect(await h.service.priceGaps()).toMatchObject({ offered: false, wines: [] });
    expect(await h.service.priceStep("v1")).toEqual({ result: "stop", why: "off", until: null });
    expect(h.llm.generateObject).not.toHaveBeenCalled();
    expect(h.spend).not.toHaveBeenCalled();
  });
});

describe("one wine of a round", () => {
  it("is looked up and kept, and never a second time", async () => {
    const h = household({});
    expect(await h.service.priceStep("v1")).toEqual({ result: "found" });
    expect(await h.service.priceStep("v1")).toEqual({ result: "known" });
    expect(h.llm.generateObject).toHaveBeenCalledTimes(1);
    expect(h.spend).toHaveBeenCalledTimes(1);
  });

  it("is paid for once when it is asked for twice at the same moment", async () => {
    const h = household({ over: { sleep: async () => undefined } });
    const both = await Promise.all([h.service.priceStep("v1"), h.service.priceStep("v1")]);
    expect(both).toEqual([{ result: "found" }, { result: "found" }]);
    expect(h.llm.generateObject).toHaveBeenCalledTimes(1);
  });

  it("is not looked up when it is not in the cellar", async () => {
    const h = household({});
    expect(await h.service.priceStep("elsewhere")).toEqual({ result: "known" });
    expect(h.llm.generateObject).not.toHaveBeenCalled();
  });

  it("has no price when nothing was found, or only one of an unknown bottle size", async () => {
    expect(
      await household({ answer: found([offer({ same_wine: false })]) }).service.priceStep("v1"),
    ).toEqual({ result: "none" });
    const h = household({ answer: found([offer({ bottle_ml: null })]) });
    expect(await h.service.priceStep("v1")).toEqual({ result: "none" });
    expect(h.values.get("v1")).toHaveLength(1);
    // Kept, so the next one does not pay for the same answer.
    expect(await h.service.priceStep("v1")).toEqual({ result: "known" });
  });

  it("says that it did not work, and that the platform's budget is used up, apart", async () => {
    expect(await household({ answer: failed("timeout") }).service.priceStep("v1")).toEqual({
      result: "failed",
    });
    expect(await household({ answer: failed("budget") }).service.priceStep("v1")).toEqual({
      result: "stop",
      why: "budget",
      until: null,
    });
  });

  it.each([
    ["day", { why: "budget", until: null }],
    ["month", { why: "month", until: "2027-01-01T00:00:00.000Z" }],
  ] as const)(
    "stops at the person's own %s, says until when, and leaves the wine as it was",
    async (share, stop) => {
      const h = household({ answer: { ...failed("budget"), share } as AiResult<unknown> });
      expect(await h.service.priceStep("v1")).toEqual({ result: "stop", ...stop });
      expect(h.repo.savePriceMiss).not.toHaveBeenCalled();
      // a tap on the wine's own page reads whose limit it is
      await expect(h.service.valuate("v1")).rejects.toMatchObject({
        code: "AI_UNAVAILABLE",
        message: AI_SHARE_USED[share],
      });
    },
  );

  it("asks for consent before anything else", async () => {
    const refused = household({ answer: failed("consent") });
    expect(await refused.service.priceStep("v1")).toMatchObject({ why: "consent" });
    const llm: LlmProvider = { generateObject: vi.fn(), mayUse: async () => false };
    const h = household({ over: { llm } });
    expect(await h.service.priceStep("v1")).toMatchObject({ result: "stop", why: "consent" });
    expect(llm.generateObject).not.toHaveBeenCalled();
    expect(h.spend).not.toHaveBeenCalled();
  });

  it("stops at the hour's allowance and says from when it can go on", async () => {
    const spendValuation = async () => {
      throw new DomainError("RATE_LIMITED", undefined, {
        retryable: true,
        limit: { name: "valuations", max: 30, windowSeconds: 3600, retryAfterSeconds: 1200 },
      });
    };
    const h = household({ over: { spendValuation } });
    expect(await h.service.priceStep("v1")).toEqual({
      result: "stop",
      why: "hour",
      until: "2026-12-28T12:20:00.000Z",
    });
    expect(h.llm.generateObject).not.toHaveBeenCalled();
  });

  it("leaves some of the hour's allowance for the pages of single wines", () => {
    expect(PRICE_ROUND_WINES).toBeLessThan(LIMITS.valuations.limit);
  });
});

describe("the month's bound", () => {
  const until = "2027-01-01T00:00:00.000Z";

  it("stops a round before it spends anything, the hour's allowance included", async () => {
    const h = household({ month: { kind: "done", until } });
    expect(await h.service.priceGaps()).toMatchObject({ offered: true, monthDoneUntil: until });
    expect(await h.service.priceStep("v1")).toEqual({ result: "stop", why: "month", until });
    expect(h.spend).not.toHaveBeenCalled();
    expect(h.llm.generateObject).not.toHaveBeenCalled();
  });

  it("is looked at again with the claim in hand: reached meanwhile, nothing is spent", async () => {
    let asked = 0;
    const h = household({
      month: async () => (++asked === 1 ? { kind: "room" } : { kind: "done", until }),
    });
    expect(await h.service.priceStep("v1")).toEqual({ result: "stop", why: "month", until });
    expect(h.llm.generateObject).not.toHaveBeenCalled();
  });

  it("holds for a tap on one wine too, in a sentence the apps know", async () => {
    const h = household({ month: { kind: "done", until } });
    await expect(h.service.valuate("v1")).rejects.toMatchObject({
      code: "AI_UNAVAILABLE",
      retryable: false,
      message: "This month's price look-ups are used up. There are new ones next month.",
    });
    expect(h.llm.generateObject).not.toHaveBeenCalled();
  });

  it("that cannot be read stops a round, and not a tap on one wine", async () => {
    let asked = 0;
    const down = async (): Promise<PriceMonth> => {
      if (++asked === 1) return { kind: "room" };
      throw new Error("database away");
    };
    const h = household({ month: down });
    expect(await h.service.priceStep("v1")).toEqual({ result: "failed" });
    expect(h.llm.generateObject).not.toHaveBeenCalled();
    await h.service.valuate("v1");
    expect(h.llm.generateObject).toHaveBeenCalledTimes(1);
  });

  it("that is not set changes nothing for a tap on one wine", async () => {
    const h = household({ month: { kind: "unset" } });
    await h.service.valuate("v1");
    expect(h.values.get("v1")).toHaveLength(1);
  });
});

/**
 * The household's month (price-month.ts) and the person's share of the AI budget (migration 0092), each as the app wires them
 * (server/services.ts), over one database in memory that answers as 0092's functions do. What they really do under a lock is
 * proved in supabase/tests/99_open_signup_guards.test.sql.
 */
describe("both limits at once", () => {
  type Hold = { id: string; user: string; task: string; usd: number };
  let holds: Hold[];
  let taken: Hold[];
  let rows: Array<{
    user_id: string;
    household_id: string;
    task: string;
    cost_usd_micro: number | null;
    cost_hold_usd_micro: number | null;
  }>;
  const costOfRow = (r: (typeof rows)[number]) => r.cost_usd_micro ?? r.cost_hold_usd_micro ?? 0;
  const one = lookUpEstimateUsdMicro();
  const dollars = (lookUps: number) => String((lookUps * one) / 1_000_000);

  beforeEach(() => {
    [holds, taken, rows] = [[], [], []];
    vi.stubEnv("OPENAI_API_KEY", "test");
    vi.stubEnv("AI_BUDGET_DAILY_USD", dollars(100));
    vi.stubEnv("AI_BUDGET_MONTHLY_USD", "");
    vi.stubEnv("AI_BUDGET_PERSON_START_USD", "");
    vi.stubEnv("AI_BUDGET_PERSON_MONTHLY_USD", "");
    paid.generateObject.mockReset();
    paid.generateObject.mockImplementation(async (req: { parse: (v: unknown) => unknown }) => {
      const answer = found();
      return answer.ok
        ? { ...answer, usage: { ...usage }, value: req.parse(answer.value) }
        : answer;
    });
    const filter = (text: string) => {
      const [, household_id, user_id] = /^household_id\.eq\.(.+),user_id\.eq\.(.+)$/.exec(text)!;
      return rows.filter((r) => r.household_id === household_id || r.user_id === user_id);
    };
    let read: typeof rows = [];
    const query = {
      select: () => query,
      eq: () => query,
      gte: () => query,
      or: (text: string) => ((read = filter(text)), query),
      order: () => query,
      range: async () => ({ data: read, error: null }),
    };
    database.client = {
      from: () => query,
      rpc: async (
        name: string,
        a: {
          p_user: string;
          p_task: string;
          p_estimate: number;
          p_person_daily: number;
          p_hold: string;
          p_usage: (typeof rows)[number];
        },
      ) => {
        if (name === "ai_budget_hold_for") {
          const used =
            rows.filter((r) => r.user_id === a.p_user).reduce((n, r) => n + costOfRow(r), 0) +
            holds.filter((h) => h.user === a.p_user).reduce((n, h) => n + h.usd, 0);
          if (used + a.p_estimate > a.p_person_daily)
            return { data: { refused: "person-day" }, error: null };
          const hold = {
            id: `hold-${taken.length + 1}`,
            user: a.p_user,
            task: a.p_task,
            usd: a.p_estimate,
          };
          holds.push(hold);
          taken.push(hold);
          return { data: { hold: hold.id }, error: null };
        }
        if (name !== "ai_usage_settle") throw new Error(name);
        const row = a.p_usage;
        const hold = holds.find((h) => h.id === a.p_hold);
        if (!hold || hold.user !== row.user_id || hold.task !== row.task)
          return { data: null, error: { code: "42501" } };
        holds = holds.filter((h) => h !== hold);
        rows.push(row);
        return { data: "recorded", error: null };
      },
    };
  });
  afterEach(() => vi.unstubAllEnvs());

  const stock: PriceGapBottle[] = ["v1", "v2", "v3", "v4"].map((vintageId) => ({
    vintageId,
    type: "red",
    year: 2015,
  }));
  /** The same household, for one of its people. */
  const as = (userId: string) =>
    household({
      stock,
      over: {
        llm: getLlmProvider(async () => true, userId),
        priceMonth: (householdId) => readPriceMonth({ householdId, userId }, NOW),
        recordUsage: ({ householdId, task, status, usage: u }) =>
          recordAiUsage({ userId, householdId, task, status, usage: u }),
      },
    });

  it("every look-up takes room in the name of who asks, and settles that same hold for them", async () => {
    vi.stubEnv("AI_PRICES_HOUSEHOLD_MONTHLY_USD", dollars(50));
    vi.stubEnv("AI_BUDGET_PERSON_DAILY_USD", dollars(50));
    const [first, second] = [as("u1"), as("u2")];
    expect(await first.service.priceStep("v1")).toEqual({ result: "found" });
    expect(await second.service.priceStep("v2")).toEqual({ result: "found" });
    await first.service.valuate("v3");
    expect(taken.map((h) => [h.user, h.task])).toEqual([
      ["u1", "wine_valuation"],
      ["u2", "wine_valuation"],
      ["u1", "wine_valuation"],
    ]);
    expect(holds).toEqual([]);
    expect(rows.map((r) => [r.user_id, r.household_id])).toEqual([
      ["u1", "h1"],
      ["u2", "h1"],
      ["u1", "h1"],
    ]);
  });

  it("the person's day stops them while the household has room, and not the others", async () => {
    vi.stubEnv("AI_PRICES_HOUSEHOLD_MONTHLY_USD", dollars(50));
    // four fifths of it are for tasks other than labels: room for two
    vi.stubEnv("AI_BUDGET_PERSON_DAILY_USD", dollars(2.6));
    const first = as("u1");
    expect(await first.service.priceStep("v1")).toEqual({ result: "found" });
    expect(await first.service.priceStep("v2")).toEqual({ result: "found" });
    expect(await first.service.priceStep("v3")).toMatchObject({ result: "stop", why: "budget" });
    expect(paid.generateObject).toHaveBeenCalledTimes(2);
    expect(rows).toHaveLength(2);
    expect(holds).toEqual([]);
    expect(await as("u2").service.priceStep("v3")).toEqual({ result: "found" });
  });

  it("the household's month stops everyone in it while each has room, before anything is held", async () => {
    vi.stubEnv("AI_PRICES_HOUSEHOLD_MONTHLY_USD", dollars(2));
    vi.stubEnv("AI_BUDGET_PERSON_DAILY_USD", dollars(50));
    expect(await as("u1").service.priceStep("v1")).toEqual({ result: "found" });
    expect(await as("u2").service.priceStep("v2")).toEqual({ result: "found" });
    for (const person of ["u1", "u2", "u3"])
      expect(await as(person).service.priceStep("v3")).toMatchObject({
        result: "stop",
        why: "month",
      });
    expect(taken).toHaveLength(2);
    expect(paid.generateObject).toHaveBeenCalledTimes(2);
  });
});
