import {
  DomainError,
  PRICE_ROUND_WINES,
  type PriceGapBottle,
  type Valuation,
  type VintageDetail,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import type { AiResult, LlmProvider } from "@/server/ai";
import type { PriceMonth } from "@/server/privileged/price-month";
import { LIMITS } from "@/server/ratelimit/service";
import { createInsightsService, type InsightsDeps } from "./service";
import { memorySpendClaims } from "./spend-claims.testkit";
import type { InsightsRepository } from "./types";

vi.mock("server-only", () => ({}));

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
  const stock = options.stock ?? [{ vintageId: "v1", type: "red", year: 2015 }];
  const unsureOf = (v: Valuation) => v.sources.every((s) => s.sizeUnknown);
  const repo = {
    getInsight: async () => ({ row: null }),
    listValuations: async (_h: string, id: string) => values.get(id) ?? [],
    addValuation: async (_h: string, id: string, v: Omit<Valuation, "valuedAt">) => {
      values.set(id, [...(values.get(id) ?? []), { ...v, valuedAt: NOW.toISOString() }]);
      return true;
    },
    listPriced: vi.fn(async () => ({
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
  return { service, values, own, llm, spend, repo };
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
    });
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
