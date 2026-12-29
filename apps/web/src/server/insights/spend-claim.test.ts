import { describe, expect, it, vi } from "vitest";
import { DomainError, type InsightOutput, type Valuation, type VintageDetail } from "@cellr/domain";
import type { LlmProvider } from "@/server/ai";
import type { GenerateObjectRequest } from "@/server/ai/types";
import {
  CLAIM_RESERVE_MS,
  CLAIM_WAIT,
  createInsightsService,
  PAID_CALL_MS,
  type InsightsDeps,
} from "./service";
import { memorySpendClaims } from "./spend-claims.testkit";
import type { InsightRow, InsightsRepository, StoredPriceMiss } from "./types";
import { MAX_WAITERS } from "./waiters";

vi.mock("server-only", () => ({}));

/** Paid once (migration 0087): requests that overlap for one household's wine cost one AI call and leave one row. */

const profile = {
  summary: "A ripe red.",
  style: "Full-bodied red",
  grapes: ["Merlot"],
  tasting: "Plum.",
  serving_temp_min_c: 16,
  serving_temp_max_c: 18,
  decant_minutes: 30,
  abv_percent: 13.5,
  pairings: ["Lamb"],
  aging: "A decade.",
  body: 4,
  tannin: 4,
  sweetness: 1,
  acidity: 3,
  flavors: [{ group: "black_fruit", notes: ["Plum"] }],
  pairing_kinds: ["lamb"],
  drink_from_year: 2020,
  drink_until_year: 2035,
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Pauillac",
  confidence: "medium",
  evidence: "producer",
  sources: [],
};
const page = "https://shop.example/w";
const price = {
  low: 40,
  high: 60,
  basis: "A shop.",
  sources: [
    {
      name: "Shop",
      url: page,
      price: 50,
      currency: "EUR",
      bottle_ml: 750,
      vintage: 2015,
      same_wine: true,
    },
  ],
};

const settle = async (turns = 12) => {
  for (let i = 0; i < turns; i++) await new Promise((r) => setImmediate(r));
};

/** One household's database and AI bill, asked by any number of requests at once. */
function world(options: { seconds?: number; answer?: "fails" | "no price" | "no size" } = {}) {
  const spend = memorySpendClaims(options.seconds ? { seconds: options.seconds } : {});
  const profiles = new Map<string, InsightRow>();
  const profileWrites: string[] = [];
  const valuations: Array<Valuation & { of: string }> = [];
  const misses = new Map<string, StoredPriceMiss>();
  const calls: GenerateObjectRequest<unknown>[] = [];
  const pending: Array<() => void> = [];
  const state = { spent: 0, hold: false, time: Date.parse("2026-12-20T12:00:00Z"), sleeps: 0 };
  const llm: LlmProvider = {
    async generateObject<T>(request: GenerateObjectRequest<T>) {
      calls.push(request as GenerateObjectRequest<unknown>);
      if (state.hold) await new Promise<void>((go) => pending.push(go));
      const usage = {
        model: "m",
        tokensIn: 1,
        tokensOut: 1,
        latencyMs: 1,
        ...(request.webSearch ? { webSearchCalls: 1 } : {}),
      };
      if (options.answer === "fails")
        return { ok: false as const, kind: "timeout" as const, usage };
      const sources =
        options.answer === "no price"
          ? []
          : price.sources.map((s) =>
              options.answer === "no size" ? { ...s, bottle_ml: null } : s,
            );
      const found = { ...price, sources };
      const value = request.parse(request.task === "wine_valuation" ? found : profile);
      return { ok: true as const, value, usage, consulted: [page] };
    },
  };
  /** One request, of a member of `householdId`. */
  function request(over: Partial<InsightsDeps> = {}, householdId = "h1") {
    const at = (v: string) => `${householdId}:${v}`;
    const repo = {
      getInsight: async (_h: string, v: string) => ({ row: profiles.get(at(v)) ?? null }),
      saveInsight: async (
        _h: string,
        v: string,
        i: { output: InsightOutput; model: string; generatedAt: string },
      ) => {
        profileWrites.push(at(v));
        profiles.set(at(v), { ...i, myValueCents: null });
        return true;
      },
      getShared: async () => ({ eligible: false, profile: null }),
      getPriceMiss: async (_h: string, v: string) => misses.get(at(v)) ?? null,
      savePriceMiss: async (_h: string, v: string, miss: Omit<StoredPriceMiss, "lookedUpAt">) => {
        misses.set(at(v), { ...miss, lookedUpAt: new Date(state.time).toISOString() });
        return true;
      },
      listValuations: async (_h: string, v: string) => valuations.filter((x) => x.of === at(v)),
      addValuation: async (_h: string, v: string, x: Omit<Valuation, "valuedAt">) => {
        valuations.push({ ...x, of: at(v), valuedAt: new Date(state.time).toISOString() });
        return true;
      },
    } as unknown as InsightsRepository;
    return createInsightsService({
      repo,
      household: async () => ({ id: householdId, currency: "EUR" }),
      vintage: async (vintageId) =>
        ({
          vintageId,
          year: 2015,
          averagePriceCents: null,
          wine: { id: "w", producer: "P", name: "N", type: "red", region: null, countryCode: "FR" },
          bottles: [],
        }) as unknown as VintageDetail,
      locale: async () => "en",
      llm,
      spendClaims: spend.claims,
      spend: async () => void (state.spent += 1),
      now: () => new Date(state.time),
      recordUsage: async () => {},
      sleep: async (ms) => {
        state.sleeps += ms;
        await settle(1);
      },
      ...over,
    });
  }
  return {
    request,
    spend,
    profiles,
    profileWrites,
    valuations,
    misses,
    calls,
    state,
    letGo: () => {
      state.hold = false;
      for (const go of pending.splice(0)) go();
    },
  };
}

/** What a request is told while another one pays. */
const running = {
  code: "AI_UNAVAILABLE",
  retryable: true,
  message: "This is already being looked up. Look again in a minute.",
};

const KINDS = [
  { kind: "value", ask: "valuate", rows: (w: ReturnType<typeof world>) => w.valuations.length },
  {
    kind: "profile",
    ask: "generate",
    rows: (w: ReturnType<typeof world>) => w.profileWrites.length,
  },
] as const;

describe("a value of an unsure bottle size", () => {
  it("is the answer for who asked at the same moment, and holds up nobody who asks after that", async () => {
    const w = world({ answer: "no size" });
    for (const round of [1, 2]) {
      w.state.time += 60_000;
      w.state.hold = true;
      const both = [w.request().valuate("v1"), w.request().valuate("v1")];
      await settle();
      w.letGo();
      const [a, b] = await Promise.all(both);
      expect(a!.valuation?.sources[0]?.sizeUnknown).toBe(true);
      expect(b).toEqual(a);
      expect(w.state.spent).toBe(round);
      expect(w.valuations).toHaveLength(round);
    }
  });
});

describe.each(KINDS)("a $kind is paid for once", ({ kind, ask, rows }) => {
  it("two requests at the same moment: one AI call, one row, and both get the answer", async () => {
    const w = world();
    w.state.hold = true;
    const both = [w.request()[ask]("v1"), w.request()[ask]("v1")];
    await settle();
    expect(w.calls).toHaveLength(1);
    w.letGo();
    const [a, b] = await Promise.all(both);
    expect(w.calls).toHaveLength(1);
    expect(w.state.spent).toBe(1);
    expect(rows(w)).toBe(1);
    expect(kind === "value" ? a!.valuation : a!.insight).not.toBeNull();
    expect(b).toEqual(a);
    expect(w.spend.held.size).toBe(0);
  });

  it("ten at once: one AI call and one row; a few wait for it, the rest hear at once that it is under way", async () => {
    const w = world();
    w.state.hold = true;
    let refused = 0;
    const all = Array.from({ length: 10 }, () =>
      w
        .request()
        [ask]("v1")
        .catch((error: unknown) => {
          refused += 1;
          throw error;
        }),
    );
    void Promise.allSettled(all);
    await settle();
    // while the answer is still being paid for
    expect(refused).toBe(9 - MAX_WAITERS);
    w.letGo();
    const ends = await Promise.allSettled(all);
    expect(w.calls).toHaveLength(1);
    expect(w.state.spent).toBe(1);
    expect(rows(w)).toBe(1);
    const views = ends.flatMap((end) => (end.status === "fulfilled" ? [end.value] : []));
    expect(views).toHaveLength(1 + MAX_WAITERS);
    for (const view of views) expect(view).toEqual(views[0]);
    for (const end of ends)
      if (end.status === "rejected") expect(end.reason).toMatchObject(running);
  });

  it("whoever waited gives the place back, however the wait ended", async () => {
    const w = world();
    w.spend.held.set(`h1:v1:${kind}`, "of-a-request-that-died");
    for (let round = 0; round < 2; round++) {
      const slept = w.state.sleeps;
      await Promise.allSettled(
        Array.from({ length: MAX_WAITERS + 3 }, () => w.request()[ask]("v1")),
      );
      expect(w.state.sleeps - slept).toBe(MAX_WAITERS * CLAIM_WAIT.forMs);
    }
  });

  it("a retry after a lost answer, while the first is still running, joins it", async () => {
    const w = world();
    w.state.hold = true;
    const lost = w.request()[ask]("v1");
    await settle();
    const retry = w.request()[ask]("v1");
    await settle();
    expect(w.calls).toHaveLength(1);
    w.letGo();
    await Promise.all([lost, retry]);
    expect(w.calls).toHaveLength(1);
    expect(rows(w)).toBe(1);
  });

  it("the answer arrived between the first look and the claim: it is given back, and nothing is spent", async () => {
    const w = world();
    let first = true;
    const slow = w.request({
      spendClaims: {
        ...w.spend.claims,
        claim: async (key) => {
          if (first) {
            first = false;
            await w.request()[ask]("v1"); // another request, from beginning to end
          }
          return w.spend.claims.claim(key);
        },
      },
    });
    const view = await slow[ask]("v1");
    expect(kind === "value" ? view.valuation : view.insight).not.toBeNull();
    expect(w.calls).toHaveLength(1);
    expect(w.state.spent).toBe(1);
    expect(rows(w)).toBe(1);
    expect(w.spend.held.size).toBe(0);
  });

  it("the producer was corrected between the first look and the claim: nothing is asked, spent or kept", async () => {
    const w = world();
    let producer = "Gewurztraminer";
    const vintage = async (vintageId: string) =>
      ({
        vintageId,
        year: 2015,
        averagePriceCents: null,
        wine: { id: "w", producer, name: "N", type: "white", region: null, countryCode: "FR" },
        bottles: [],
      }) as unknown as VintageDetail;
    const claims = {
      ...w.spend.claims,
      claim: async (key: Parameters<typeof w.spend.claims.claim>[0]) => {
        producer = "Trimbach";
        return w.spend.claims.claim(key);
      },
    };
    await expect(w.request({ vintage, spendClaims: claims })[ask]("v1")).rejects.toMatchObject({
      code: "CONFLICT",
      retryable: true,
    });
    expect(w.calls).toHaveLength(0);
    expect(w.state.spent).toBe(0);
    expect(rows(w)).toBe(0);
    expect(w.spend.held.size).toBe(0);
    // asked again it is about the right one
    await w.request({ vintage })[ask]("v1");
    expect(w.calls).toHaveLength(1);
    expect(w.calls[0]!.user).toContain("Trimbach");
  });

  it("the one that pays fails: whoever waited for it pays nothing, and asking again later may", async () => {
    const w = world({ answer: "fails" });
    w.state.hold = true;
    const all = Array.from({ length: 5 }, () => w.request()[ask]("v1"));
    await settle();
    w.letGo();
    const ends = await Promise.allSettled(all);
    for (const end of ends)
      expect(end).toMatchObject({
        status: "rejected",
        reason: { code: "AI_UNAVAILABLE", retryable: true },
      });
    // only what ONE failed request costs (a profile is tried once more, without search)
    expect(w.calls).toHaveLength(kind === "value" ? 1 : 2);
    expect(w.state.spent).toBe(1);
    expect(w.spend.held.size).toBe(0);
    await expect(w.request()[ask]("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(w.state.spent).toBe(2);
  });

  it("the wait is bounded, and running out of it pays nothing", async () => {
    const w = world();
    w.spend.held.set(`h1:v1:${kind}`, "of-a-request-that-died");
    await expect(w.request()[ask]("v1")).rejects.toMatchObject(running);
    expect(w.state.sleeps).toBe(CLAIM_WAIT.forMs);
    expect(w.calls).toHaveLength(0);
    expect(w.state.spent).toBe(0);
    // someone else's claim is not given back
    expect(w.spend.held.get(`h1:v1:${kind}`)).toBe("of-a-request-that-died");
  });

  it.each([
    ["the connection fails", new Error("connection reset"), running],
    [
      "the database is away",
      new DomainError("AI_UNAVAILABLE", undefined, { retryable: true }),
      running,
    ],
    ["the wine was deleted", new DomainError("NOT_FOUND"), { code: "NOT_FOUND" }],
    ["the person left the household", new DomainError("FORBIDDEN"), { code: "FORBIDDEN" }],
    [
      "the database step is gone",
      new DomainError("AI_UNAVAILABLE", "one more database step"),
      { code: "AI_UNAVAILABLE", retryable: false },
    ],
  ])("while waiting, %s: the wait ends at once and nothing is spent", async (_name, error, end) => {
    const w = world();
    w.spend.held.set(`h1:v1:${kind}`, "of-another-request");
    const asked = vi.fn(async () => {
      throw error;
    });
    await expect(
      w.request({ spendClaims: { ...w.spend.claims, running: asked } })[ask]("v1"),
    ).rejects.toMatchObject(end);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(w.state.sleeps).toBe(CLAIM_WAIT.everyMs);
    expect(w.calls).toHaveLength(0);
    expect(w.state.spent).toBe(0);
  });

  it("the question about the claim fails, but the answer is there: it is given", async () => {
    const w = world();
    let other: Promise<unknown> | null = null;
    const view = await w
      .request({
        spendClaims: {
          ...w.spend.claims,
          claim: async () => ({ token: null }),
          running: async () => {
            await (other ??= w.request()[ask]("v1"));
            throw new Error("connection reset");
          },
        },
      })
      [ask]("v1");
    expect(kind === "value" ? view.valuation : view.insight).not.toBeNull();
    expect(w.calls).toHaveLength(1);
  });

  it("the claim cannot be asked (missing function, database away): nothing is spent", async () => {
    const w = world();
    const claim = vi.fn(async () => {
      throw new Error("function public.claim_ai_spend does not exist");
    });
    await expect(
      w.request({ spendClaims: { ...w.spend.claims, claim } })[ask]("v1"),
    ).rejects.toMatchObject({ code: "AI_UNAVAILABLE", retryable: true });
    expect(claim).toHaveBeenCalledTimes(1);
    expect(w.calls).toHaveLength(0);
    expect(w.state.spent).toBe(0);
  });

  it("the database refuses the person: said as that, and nothing is spent", async () => {
    const w = world();
    await expect(
      w
        .request({
          spendClaims: {
            ...w.spend.claims,
            claim: async () => {
              throw new DomainError("FORBIDDEN");
            },
          },
        })
        [ask]("v1"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(w.calls).toHaveLength(0);
    expect(w.state.spent).toBe(0);
  });

  it("without a household or a consent of their own, a person takes no claim", async () => {
    const w = world();
    await expect(
      w
        .request({
          household: async () => {
            throw new DomainError("NOT_FOUND");
          },
        })
        [ask]("v1"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const llm = { generateObject: vi.fn(), mayUse: async () => false } as unknown as LlmProvider;
    await expect(w.request({ llm })[ask]("v1")).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(w.spend.asked).toEqual([]);
    expect(w.state.spent).toBe(0);
  });

  it("the claim comes before the allowance, and is given back when the allowance is used up", async () => {
    const w = world();
    const held: number[] = [];
    await expect(
      w
        .request({
          spend: async () => {
            held.push(w.spend.held.size);
            throw new DomainError("RATE_LIMITED");
          },
        })
        [ask]("v1"),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(held).toEqual([1]);
    expect(w.spend.held.size).toBe(0);
    expect(w.calls).toHaveLength(0);
  });

  it("giving the claim back fails: the answer is returned all the same", async () => {
    const w = world();
    const view = await w
      .request({
        spendClaims: {
          ...w.spend.claims,
          release: async () => {
            throw new Error("connection reset");
          },
        },
      })
      [ask]("v1");
    expect(kind === "value" ? view.valuation : view.insight).not.toBeNull();
  });

  it("another vintage and another household never wait for it", async () => {
    const w = world();
    w.state.hold = true;
    const all = [w.request()[ask]("v1"), w.request()[ask]("v2"), w.request({}, "h2")[ask]("v1")];
    await settle();
    expect(w.calls).toHaveLength(3);
    w.letGo();
    await Promise.all(all);
    expect(w.state.sleeps).toBe(0);
  });

  it("too little of the claim is left for a paid call: none is started", async () => {
    const seconds =
      (CLAIM_RESERVE_MS + PAID_CALL_MS[kind === "value" ? "valuation" : "research"]) / 1_000 - 1;
    const w = world({ seconds });
    await expect(w.request()[ask]("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(w.calls).toHaveLength(0);
    expect(w.state.spent).toBe(0);
    expect(w.spend.held.size).toBe(0);
  });

  it("the call is told how long the claim still lasts, less the time to write the answer down", async () => {
    const w = world({ seconds: 300 });
    await w.request()[ask]("v1");
    expect(w.calls[0]!.timeLeftMs!()).toBe(300_000 - CLAIM_RESERVE_MS);
    w.state.time += 10_000;
    expect(w.calls[0]!.timeLeftMs!()).toBe(290_000 - CLAIM_RESERVE_MS);
  });
});

describe("a value that another request looked up", () => {
  it("comes in the currency it was made in, also when the household keeps another one by now", async () => {
    const w = world();
    w.state.hold = true;
    const paying = w.request().valuate("v1");
    await settle();
    // the household changed its currency while the lookup was on its way
    const waiting = w
      .request({ household: async () => ({ id: "h1", currency: "SEK" }) })
      .valuate("v1");
    await settle();
    w.letGo();
    const [paid, waited] = await Promise.all([paying, waiting]);
    expect(waited.valuation).toEqual(paid.valuation);
    expect(waited.valuation?.currency).toBe("EUR");
    expect(waited.valueHistory).toEqual(paid.valueHistory);
    expect(waited.valueHistory).toHaveLength(1);
    expect(waited.currency).toBe("SEK");
    expect(w.calls).toHaveLength(1);
    expect(w.state.spent).toBe(1);
  });
});

describe("a lookup that finds no price", () => {
  const noPrice = { code: "NOT_FOUND", message: "No price with a trustworthy source was found." };

  it("whoever waited for it hears that too, not that the AI is away, and pays nothing", async () => {
    const w = world({ answer: "no price" });
    w.state.hold = true;
    const all = Array.from({ length: 3 }, () => w.request().valuate("v1"));
    await settle();
    w.letGo();
    for (const end of await Promise.allSettled(all))
      expect(end).toMatchObject({ status: "rejected", reason: noPrice });
    expect(w.calls).toHaveLength(1);
    expect(w.state.spent).toBe(1);
    expect(w.valuations).toHaveLength(0);
    // and it is paid for once: the next ask waits two weeks, whoever asks
    await expect(w.request().valuate("v1")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(w.calls).toHaveLength(1);
    w.state.time += 14 * 86_400_000;
    await expect(w.request().valuate("v1")).rejects.toMatchObject(noPrice);
    expect(w.calls).toHaveLength(2);
    // another household pays for its own
    await expect(w.request({}, "h2").valuate("v1")).rejects.toMatchObject(noPrice);
    expect(w.calls).toHaveLength(3);
  });

  it("found by another server process while this request waited: no price, and nothing paid", async () => {
    const w = world({ answer: "no price" });
    let other: Promise<unknown> | null = null;
    const elsewhere = {
      ...w.spend.claims,
      claim: async () => ({ token: null }) as const,
      running: async () => {
        other ??= w
          .request()
          .valuate("v1")
          .catch(() => null);
        await other;
        return false;
      },
    };
    await expect(w.request({ spendClaims: elsewhere }).valuate("v1")).rejects.toMatchObject(
      noPrice,
    );
    expect(w.calls).toHaveLength(1);
    expect(w.state.spent).toBe(1);
  });

  it("the other request ran in another server process: only that nothing came of it", async () => {
    const w = world();
    let asked = 0;
    const elsewhere = {
      ...w.spend.claims,
      claim: async () => ({ token: null }) as const,
      running: async () => ++asked < 3,
    };
    await expect(w.request({ spendClaims: elsewhere }).valuate("v1")).rejects.toMatchObject({
      code: "AI_UNAVAILABLE",
      retryable: true,
    });
    expect(w.calls).toHaveLength(0);
  });
});

describe("what one claim covers", () => {
  it("a value and a profile of the same wine are two purchases", async () => {
    const w = world();
    w.state.hold = true;
    const all = [w.request().valuate("v1"), w.request().generate("v1")];
    await settle();
    expect(w.calls.map((c) => c.task).sort()).toEqual(["wine_insight", "wine_valuation"]);
    w.letGo();
    await Promise.all(all);
  });

  it("a household keeps one profile per vintage: two members with two languages still pay once", async () => {
    const w = world();
    w.state.hold = true;
    const all = [
      w.request({ locale: async () => "en" }).generate("v1"),
      w.request({ locale: async () => "nl" }).generate("v1"),
    ];
    await settle();
    w.letGo();
    const [a, b] = await Promise.all(all);
    expect(w.calls).toHaveLength(1);
    expect(w.profileWrites).toHaveLength(1);
    expect(b).toEqual(a);
  });

  it("a slow research leaves too little time: the second call, without search, is not made", async () => {
    const w = world({ answer: "fails", seconds: 100 }); // 70 s to pay in
    const deps: Partial<InsightsDeps> = {
      // the first call took a minute
      recordUsage: async () => void (w.state.time += 60_000),
    };
    await expect(w.request(deps).generate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(w.calls).toHaveLength(1);
  });

  it("the whole wait, with its questions to the database, ends before a phone that gives up after 60 s", () => {
    const questions = (CLAIM_WAIT.forMs / CLAIM_WAIT.everyMs) * 300; // two per look, slowly
    expect(CLAIM_WAIT.forMs + questions).toBeLessThanOrEqual(55_000);
  });

  it("the longest possible run fits in one claim (300 s, supabase/migrations/20270106000087)", () => {
    // waiting for another household's research, then the research, then the plain call and its one repair
    const longest = CLAIM_WAIT.forMs + PAID_CALL_MS.research + 2 * PAID_CALL_MS.plain;
    expect(longest + CLAIM_RESERVE_MS).toBeLessThan(300_000);
  });

  it("a second value within the month is refused before any claim, as before", async () => {
    const w = world();
    await w.request().valuate("v1");
    await expect(w.request().valuate("v1")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(w.spend.asked).toHaveLength(1);
    expect(w.calls).toHaveLength(1);
  });
});
