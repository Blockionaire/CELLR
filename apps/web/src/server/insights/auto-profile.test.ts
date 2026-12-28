import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  DomainError,
  InsightOutputSchema,
  PROFILE_VERSION,
  type VintageDetail,
} from "@cellr/domain";
import type { AiResult, LlmProvider } from "@/server/ai";
import { AUTO_PROFILE, profileAfterAdd, startTimes, type AutoProfileDeps } from "./auto-profile";
import { createInsightsService, type InsightsDeps } from "./service";
import { memorySpendClaims } from "./spend-claims.testkit";
import type { InsightRow, InsightsRepository } from "./types";

vi.mock("server-only", () => ({}));
const logInfo = vi.hoisted(() => vi.fn());
vi.mock("@/server/log", () => ({ logInfo, logWarn: vi.fn(), logError: vi.fn() }));

const T0 = Date.parse("2026-12-28T20:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1_000);

describe("start times: calm, one after another, the same for whoever computes them", () => {
  it("one wine at a time starts at once; wines that came in together are one slot apart", () => {
    expect(startTimes([{ vintageId: "a", at: at(0) }])).toEqual(new Map([["a", T0]]));
    const burst = startTimes([
      { vintageId: "c", at: at(2) },
      { vintageId: "a", at: at(0) },
      { vintageId: "b", at: at(1) },
    ]);
    expect([...burst]).toEqual([
      ["a", T0],
      ["b", T0 + AUTO_PROFILE.slotMs],
      ["c", T0 + 2 * AUTO_PROFILE.slotMs],
    ]);
  });
  it("a wine added long after the others starts when it came in, not in a queue", () => {
    const starts = startTimes([
      { vintageId: "a", at: at(0) },
      { vintageId: "b", at: at(300) },
    ]);
    expect(starts.get("b")).toBe(T0 + 300_000);
  });
  it("the same rows in another order give the same times", () => {
    const rows = [
      { vintageId: "x", at: at(5) },
      { vintageId: "y", at: at(5) },
      { vintageId: "z", at: at(1) },
    ];
    expect([...startTimes(rows)]).toEqual([...startTimes([...rows].reverse())]);
  });
});

function fakes(over: Partial<AutoProfileDeps> = {}) {
  const state = { generated: [] as string[], reused: [] as string[], slept: [] as number[] };
  const deps: AutoProfileDeps = {
    enabled: true,
    householdId: async () => "h1",
    bottlesOf: async () => 1,
    firstsSince: async () => [{ vintageId: "v1", at: at(0) }],
    reuse: async (id) => (state.reused.push(id), false),
    generate: async (id) => void state.generated.push(id),
    now: () => at(0),
    sleep: async (ms) => void state.slept.push(ms),
    ...over,
  };
  return { deps, state };
}
const added = (over: { vintageId?: string; bottleIds?: string[]; replayed?: boolean } = {}) => ({
  vintageId: "v1",
  bottleIds: ["b1"],
  ...over,
});

describe("after a wine is added", () => {
  it("with the switch off nothing is looked at at all", async () => {
    const bottlesOf = vi.fn(async () => 1);
    const { deps, state } = fakes({ enabled: false, bottlesOf });
    expect(await profileAfterAdd(deps, added())).toBe("off");
    expect(bottlesOf).not.toHaveBeenCalled();
    expect(state.generated).toEqual([]);
  });

  it("a wine that came in for the first time gets its profile asked for, once", async () => {
    const { deps, state } = fakes();
    expect(await profileAfterAdd(deps, added())).toBe("asked");
    expect(state.reused).toEqual(["v1"]); // what exists is taken for free first
    expect(state.generated).toEqual(["v1"]);
    expect(state.slept).toEqual([]);
  });

  it("a retry of the same add (a replay) starts nothing", async () => {
    const { deps, state } = fakes();
    expect(await profileAfterAdd(deps, added({ replayed: true }))).toBe("replayed");
    expect(state.generated).toEqual([]);
  });

  it("a bottle more of a wine the household already had (an import, an earlier photo) starts nothing", async () => {
    // Two bottles of this wine in all, one of them from this add: it was there before.
    const { deps, state } = fakes({ bottlesOf: async () => 2 });
    expect(await profileAfterAdd(deps, added())).toBe("not-first");
    expect(state.reused).toEqual([]);
    expect(state.generated).toEqual([]);
    // Three bottles added at once of a new wine: still its first add.
    const three = fakes({ bottlesOf: async () => 3 });
    expect(await profileAfterAdd(three.deps, added({ bottleIds: ["b1", "b2", "b3"] }))).toBe(
      "asked",
    );
  });

  it("a profile that already exists, own or shared, is all it takes: nothing is paid", async () => {
    const { deps, state } = fakes({ reuse: async () => true });
    expect(await profileAfterAdd(deps, added())).toBe("reused");
    expect(state.generated).toEqual([]);
  });

  it("in a Bulk Scan each wine waits for its turn; past the longest wait it keeps the button", async () => {
    const burst = Array.from({ length: 8 }, (_, i) => ({ vintageId: `v${i}`, at: at(i) }));
    const outcomes: string[] = [];
    const waits: number[] = [];
    for (let i = 0; i < burst.length; i++) {
      const { deps, state } = fakes({
        firstsSince: async () => burst,
        now: () => at(i), // each add looks right after it came in
      });
      outcomes.push(await profileAfterAdd(deps, added({ vintageId: `v${i}` })));
      waits.push(state.slept[0] ?? 0);
    }
    const started = outcomes.filter((o) => o === "asked").length;
    expect(started).toBe(Math.floor(AUTO_PROFILE.waitMs / AUTO_PROFILE.slotMs) + 1);
    expect(outcomes.slice(started).every((o) => o === "too-many")).toBe(true);
    // one slot apart: never two started at the same moment
    for (let i = 1; i < started; i++)
      expect(i * AUTO_PROFILE.slotMs - waits[i]! - i * 1_000).toBe(0);
    expect(Math.max(...waits)).toBeLessThanOrEqual(AUTO_PROFILE.waitMs);
  });

  it("whatever stops it, it stops quietly: no throw, and the log names only a code", async () => {
    const reasons = [
      new DomainError("CONSENT_REQUIRED"),
      new DomainError("RATE_LIMITED"),
      new DomainError("AI_UNAVAILABLE", "You have used today's share."),
      new Error("a message that must not be logged"),
    ];
    for (const error of reasons) {
      logInfo.mockClear();
      const { deps } = fakes({
        generate: async () => {
          throw error;
        },
      });
      expect(await profileAfterAdd(deps, added())).toBe("stopped");
      expect(logInfo).toHaveBeenCalledTimes(1);
      const fields = logInfo.mock.calls[0]![1] as Record<string, unknown>;
      expect(Object.keys(fields)).toEqual(["reason"]);
      expect(JSON.stringify(fields)).not.toMatch(/message|share|v1|h1/);
    }
    // the database itself failing before anything was asked: also quiet
    const { deps } = fakes({
      bottlesOf: async () => {
        throw new DomainError("INTERNAL");
      },
    });
    await expect(profileAfterAdd(deps, added())).resolves.toBe("stopped");
  });
});

describe("the add route", () => {
  const route = readFileSync(
    new URL("../../app/api/v1/bottles/route.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  it("answers with the added bottles first and asks for the profile only after the answer", () => {
    expect(route).toContain("after(() => services.profileAfterAdd(added));");
    expect(route).toContain("return created(added);");
    // never awaited inside the request
    expect(route).not.toMatch(/await services\.profileAfterAdd/);
  });
});

// ---- The automatic mode of the real profile service: the same consent, claim, limit and budget as a tap ----

const raw = {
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
  flavors: [{ group: "black_fruit" as const, notes: ["Plum"] }],
  pairing_kinds: ["lamb" as const],
  drink_from_year: 2020,
  drink_until_year: 2035,
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Pauillac",
  confidence: "medium" as const,
  evidence: "producer" as const,
  sources: [] as Array<{ name: string; url: string }>,
};
const usage = { model: "test-model", tokensIn: 10, tokensOut: 20, latencyMs: 5 };
const detail = {
  vintageId: "v1",
  year: 2015,
  averagePriceCents: 3000,
  wine: {
    id: "w1",
    producer: "Margaux",
    name: "Pavillon",
    type: "red",
    region: "Bordeaux",
    countryCode: "FR",
    appellation: null,
  },
  bottles: [{ id: "b1" }],
} as unknown as VintageDetail;

function profiles(
  over: Partial<InsightsDeps> = {},
  options: { stored?: InsightRow | null; answer?: AiResult<unknown>; mayUse?: boolean } = {},
) {
  const spend = memorySpendClaims();
  const calls: unknown[] = [];
  const slept: number[] = [];
  const repo = {
    getInsight: vi.fn(async () => ({ row: options.stored ?? null })),
    saveInsight: vi.fn(async () => true),
    listValuations: vi.fn(async () => []),
    getPriceMiss: vi.fn(async () => null),
    getShared: vi.fn(async () => ({ eligible: false, profile: null })),
  } as unknown as InsightsRepository;
  const answer = options.answer ?? { ok: true as const, value: raw, usage };
  const llm: LlmProvider = {
    mayUse: async () => options.mayUse ?? true,
    generateObject: (async (req: { parse: (v: unknown) => unknown; webSearch?: boolean }) => {
      calls.push(req);
      return answer.ok
        ? { ...answer, value: req.parse(answer.value), usage: { webSearchCalls: 1, ...usage } }
        : answer;
    }) as LlmProvider["generateObject"],
  };
  const service = createInsightsService({
    repo,
    household: async () => ({ id: "h1", currency: "EUR" }),
    vintage: async () => detail,
    locale: async () => "en",
    llm,
    spendClaims: spend.claims,
    spend: async () => {},
    sleep: async (ms) => void slept.push(ms),
    now: () => new Date("2026-12-28T20:00:00Z"),
    recordUsage: async () => {},
    ...over,
  });
  const automatic = (deps: Partial<AutoProfileDeps> = {}) =>
    profileAfterAdd(
      {
        ...fakes().deps,
        reuse: async (id) => (await service.reuse(id)).insight !== null,
        generate: async (id) => void (await service.generate(id, { automatic: true })),
        ...deps,
      },
      added(),
    );
  return { service, repo, calls, slept, spend, automatic };
}

describe("the automatic profile goes through exactly what a tap goes through", () => {
  it("a new wine: one call, checked and kept", async () => {
    const { calls, repo, automatic } = profiles();
    expect(await automatic()).toBe("asked");
    expect(calls).toHaveLength(1);
    expect(repo.saveInsight).toHaveBeenCalledTimes(1);
  });

  it("without the person's AI consent nothing is sent", async () => {
    const { calls, automatic } = profiles({}, { mayUse: false });
    expect(await automatic()).toBe("stopped");
    expect(calls).toHaveLength(0);
  });

  it("the hourly profile limit reached: no call, no error in the person's face", async () => {
    const { calls, automatic } = profiles({
      spend: async () => {
        throw new DomainError("RATE_LIMITED");
      },
    });
    expect(await automatic()).toBe("stopped");
    expect(calls).toHaveLength(0);
  });

  it("the budget or the person's share refused it: no profile, nothing kept", async () => {
    const { repo, automatic } = profiles(
      {},
      {
        answer: {
          ok: false,
          kind: "budget",
          share: "day",
          usage: { ...usage, notSent: true },
        } as AiResult<unknown>,
      },
    );
    expect(await automatic()).toBe("stopped");
    expect(repo.saveInsight).not.toHaveBeenCalled();
  });

  it("already being made by another request: it stops at once instead of waiting, and pays nothing", async () => {
    const { calls, slept, spend, automatic } = profiles();
    await spend.claims.claim({ householdId: "h1", vintageId: "v1", kind: "profile" });
    expect(await automatic()).toBe("stopped");
    expect(calls).toHaveLength(0);
    expect(slept).toEqual([]);
  });

  it("an existing profile, even an older one a tap would write again, is never written again by itself", async () => {
    const older: InsightRow = {
      output: InsightOutputSchema.parse({
        researched: false,
        summary: "Older words.",
        style: "Full",
        grapes: ["Merlot"],
        tasting: "Plum.",
        serving: null,
        decantMinutes: 30,
        pairings: ["Lamb"],
        aging: "A decade.",
        confidence: "low",
        version: PROFILE_VERSION - 1,
      }),
      model: "m",
      generatedAt: "2026-01-01T00:00:00Z",
    } as InsightRow;
    const { calls, service, automatic } = profiles({}, { stored: older });
    expect(await automatic({ reuse: async () => false })).toBe("asked");
    expect(calls).toHaveLength(0);
    // a tap still may
    await service.generate("v1");
    expect(calls.length).toBeGreaterThan(0);
  });
});
