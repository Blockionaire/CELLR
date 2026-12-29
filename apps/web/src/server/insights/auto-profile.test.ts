import { describe, expect, it, vi } from "vitest";
import {
  DomainError,
  InsightOutputSchema,
  PROFILE_VERSION,
  type AddBottles,
  type AddBottlesResult,
  type VintageDetail,
} from "@cellr/domain";
import type { AiResult, LlmProvider } from "@/server/ai";
import {
  AUTO_PROFILE,
  addThenProfile,
  planAutoProfile,
  profileAfterAdd,
  runAutoProfile,
  startTimes,
  type AutoProfileDeps,
  type AutoProfilePlan,
} from "./auto-profile";
import { createInsightsService, type InsightsDeps } from "./service";
import { memorySpendClaims } from "./spend-claims.testkit";
import type { InsightRow, InsightsRepository } from "./types";

vi.mock("server-only", () => ({}));
const logInfo = vi.hoisted(() => vi.fn());
vi.mock("@/server/log", () => ({ logInfo, logWarn: vi.fn(), logError: vi.fn() }));

const T0 = Date.parse("2026-12-28T20:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1_000);
const DEADLINE = T0 + AUTO_PROFILE.routeMs - AUTO_PROFILE.settleMs;

describe("start times: calm, one after another, the same for whoever computes them", () => {
  it("one wine starts at once; wines that came in together are one slot apart", () => {
    expect(startTimes([{ householdId: "h1", vintageId: "a", at: at(0) }])).toEqual(
      new Map([["h1/a", T0]]),
    );
    const burst = startTimes([
      { householdId: "h1", vintageId: "c", at: at(2) },
      { householdId: "h1", vintageId: "a", at: at(0) },
      { householdId: "h1", vintageId: "b", at: at(1) },
    ]);
    expect([...burst]).toEqual([
      ["h1/a", T0],
      ["h1/b", T0 + AUTO_PROFILE.slotMs],
      ["h1/c", T0 + 2 * AUTO_PROFILE.slotMs],
    ]);
  });
  it("the same rows in another order give the same times", () => {
    const rows = [
      { householdId: "h1", vintageId: "x", at: at(5) },
      { householdId: "h1", vintageId: "y", at: at(5) },
      { householdId: "h1", vintageId: "z", at: at(1) },
    ];
    expect([...startTimes(rows)]).toEqual([...startTimes([...rows].reverse())]);
  });
});

function fakes(over: Partial<AutoProfileDeps> = {}) {
  const state = {
    generated: [] as Array<{ vintageId: string; householdId: string; deadline: number }>,
    reused: [] as Array<{ vintageId: string; householdId: string }>,
    slept: [] as number[],
  };
  const deps: AutoProfileDeps = {
    enabled: true,
    householdOf: async () => "h1",
    isActive: async (id) => id === "h1",
    bottlesOf: async () => 1,
    consented: async () => true,
    firstsSince: async () => [{ householdId: "h1", vintageId: "v1", at: at(0) }],
    reuse: async (vintageId, householdId) => (state.reused.push({ vintageId, householdId }), false),
    generate: async (vintageId, householdId, deadline) =>
      void state.generated.push({ vintageId, householdId, deadline }),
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
    const householdOf = vi.fn(async () => "h1");
    const { deps, state } = fakes({ enabled: false, householdOf });
    expect(await profileAfterAdd(deps, added(), T0)).toBe("off");
    expect(householdOf).not.toHaveBeenCalled();
    expect(state.generated).toEqual([]);
  });

  it("a wine new to the household: free first, then asked once, for that household, before the deadline", async () => {
    const { deps, state } = fakes();
    expect(await profileAfterAdd(deps, added(), T0)).toBe("asked");
    expect(state.reused).toEqual([{ vintageId: "v1", householdId: "h1" }]);
    expect(state.generated).toEqual([{ vintageId: "v1", householdId: "h1", deadline: DEADLINE }]);
    expect(state.slept).toEqual([]);
  });

  it("a replay of the same add starts nothing", async () => {
    const { deps, state } = fakes();
    expect(await profileAfterAdd(deps, added({ replayed: true }), T0)).toBe("replayed");
    expect(state.generated).toEqual([]);
  });

  it("a bottle more of a wine the household already had starts nothing", async () => {
    const { deps, state } = fakes({ bottlesOf: async () => 2 });
    expect(await profileAfterAdd(deps, added(), T0)).toBe("not-first");
    expect(state.reused).toEqual([]);
    expect(state.generated).toEqual([]);
    const three = fakes({ bottlesOf: async () => 3 });
    expect(await profileAfterAdd(three.deps, added({ bottleIds: ["b1", "b2", "b3"] }), T0)).toBe(
      "asked",
    );
  });

  it("without the person's consent for wine information nothing is started, and nothing is read past it", async () => {
    const firstsSince = vi.fn(async () => null);
    const { deps, state } = fakes({ consented: async () => false, firstsSince });
    expect(await profileAfterAdd(deps, added(), T0)).toBe("no-consent");
    expect(firstsSince).not.toHaveBeenCalled();
    expect(state.reused).toEqual([]);
    expect(state.generated).toEqual([]);
  });

  it("an existing profile, own or shared, is all it takes: nothing is paid", async () => {
    const { deps, state } = fakes({ reuse: async () => true });
    expect(await profileAfterAdd(deps, added(), T0)).toBe("reused");
    expect(state.generated).toEqual([]);
  });

  describe("bound to the household that received the bottles", () => {
    it("bottles that cannot be placed in one household, or a household no longer active: nothing", async () => {
      for (const over of [
        { householdOf: async () => null },
        { isActive: async () => false },
      ] satisfies Partial<AutoProfileDeps>[]) {
        const { deps, state } = fakes(over);
        expect(await profileAfterAdd(deps, added(), T0)).toBe("moved");
        expect(state.reused).toEqual([]);
        expect(state.generated).toEqual([]);
      }
    });

    it("the person switched household while the wine waited for its turn: it stops before anything is paid", async () => {
      let active = "h1";
      const { deps, state } = fakes({
        firstsSince: async () => [
          { householdId: "h1", vintageId: "v0", at: at(0) },
          { householdId: "h1", vintageId: "v1", at: at(1) },
        ],
        now: () => at(1),
        isActive: async (id) => id === active,
        sleep: async () => {
          active = "h2";
        },
      });
      expect(await profileAfterAdd(deps, added(), T0)).toBe("moved");
      expect(state.generated).toEqual([]);
    });
  });

  describe("five is a real ceiling per person and window", () => {
    it("a Bulk Scan: the first five start one slot apart, the rest keep the button", async () => {
      const burst = Array.from({ length: 8 }, (_, i) => ({
        householdId: "h1",
        vintageId: `v${i}`,
        at: at(i),
      }));
      const outcomes: string[] = [];
      const waits: number[] = [];
      for (let i = 0; i < burst.length; i++) {
        const { deps, state } = fakes({ firstsSince: async () => burst, now: () => at(i) });
        outcomes.push(await profileAfterAdd(deps, added({ vintageId: `v${i}` }), T0 + i * 1_000));
        waits.push(state.slept[0] ?? 0);
      }
      expect(outcomes).toEqual([...Array(5).fill("asked"), ...Array(3).fill("too-many")]);
      for (let i = 1; i < 5; i++) expect(waits[i]).toBe(i * AUTO_PROFILE.slotMs - i * 1_000);
    });

    it("five in one household, a switch, five in another: still five for the person", async () => {
      const inA = Array.from({ length: 5 }, (_, i) => ({
        householdId: "hA",
        vintageId: `a${i}`,
        at: at(i),
      }));
      const inB = Array.from({ length: 5 }, (_, i) => ({
        householdId: "hB",
        vintageId: `b${i}`,
        at: at(60 + i),
      }));
      for (let i = 0; i < 5; i++) {
        const { deps, state } = fakes({
          householdOf: async () => "hB",
          isActive: async (id) => id === "hB",
          firstsSince: async () => [...inA, ...inB],
          now: () => at(60 + i),
        });
        expect(
          await profileAfterAdd(deps, added({ vintageId: `b${i}` }), T0 + (60 + i) * 1_000),
        ).toBe("too-many");
        expect(state.generated).toEqual([]);
      }
      // the same wine in two households is two arrivals, each in its own household's turn
      const same = [
        { householdId: "hA", vintageId: "v1", at: at(0) },
        { householdId: "hB", vintageId: "v1", at: at(1) },
      ];
      expect([...startTimes(same)]).toEqual([
        ["hA/v1", T0],
        ["hB/v1", T0 + AUTO_PROFILE.slotMs],
      ]);
    });

    it("a sixth wine later in the same window gets none either", async () => {
      const five = Array.from({ length: 5 }, (_, i) => ({
        householdId: "h1",
        vintageId: `v${i}`,
        at: at(i),
      }));
      const late = { householdId: "h1", vintageId: "v5", at: at(400) };
      const { deps, state } = fakes({
        firstsSince: async () => [...five, late],
        now: () => at(400),
      });
      expect(await profileAfterAdd(deps, added({ vintageId: "v5" }), T0 + 400_000)).toBe(
        "too-many",
      );
      expect(state.generated).toEqual([]);
    });

    it("an arrival that cannot be found, or a window too full to read: nothing on a guess", async () => {
      for (const firstsSince of [
        async () => [{ householdId: "h1", vintageId: "other", at: at(0) }],
        async () => null,
      ]) {
        const { deps, state } = fakes({ firstsSince });
        expect(await profileAfterAdd(deps, added(), T0)).toBe("unknown");
        expect(state.generated).toEqual([]);
      }
    });
  });

  describe("one absolute deadline for the route", () => {
    it("every wait plus a whole profile ends before the deadline, with time kept to settle", async () => {
      const burst = Array.from({ length: 5 }, (_, i) => ({
        householdId: "h1",
        vintageId: `v${i}`,
        at: at(0),
      }));
      for (let i = 0; i < 5; i++) {
        const { deps, state } = fakes({ firstsSince: async () => burst });
        expect(await profileAfterAdd(deps, added({ vintageId: `v${i}` }), T0)).toBe("asked");
        const wait = state.slept[0] ?? 0;
        expect(T0 + wait + AUTO_PROFILE.profileMs).toBeLessThanOrEqual(DEADLINE);
        expect(state.generated[0]!.deadline).toBe(DEADLINE);
      }
      expect(DEADLINE - T0).toBeLessThanOrEqual(AUTO_PROFILE.routeMs - AUTO_PROFILE.settleMs);
    });

    it("a request that already took long: a turn that would not fit is not started", async () => {
      const { deps, state } = fakes({
        firstsSince: async () => [
          { householdId: "h1", vintageId: "v0", at: at(0) },
          { householdId: "h1", vintageId: "v1", at: at(0) },
        ],
      });
      // the request came in 150 s ago: 35 s wait + a whole profile no longer fits before the deadline
      expect(await profileAfterAdd(deps, added(), T0 - 150_000)).toBe("too-many");
      expect(state.generated).toEqual([]);
    });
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
      expect(await profileAfterAdd(deps, added(), T0)).toBe("stopped");
      const fields = logInfo.mock.calls[0]![1] as Record<string, unknown>;
      expect(Object.keys(fields)).toEqual(["reason"]);
      expect(JSON.stringify(fields)).not.toMatch(/message|share|v1|h1/);
    }
  });
});

describe("POST /bottles (addThenProfile)", () => {
  const input = { wineId: "w1", year: 2015, quantity: 1 } as AddBottles;
  const result = {
    vintageId: "v1",
    bottleIds: ["b1"],
    year: 2015,
  } as unknown as AddBottlesResult;
  const started: AutoProfilePlan = {
    start: true,
    householdId: "h1",
    startAt: T0,
    deadline: DEADLINE,
  };
  /** The add's answer for a programmed world, and whether a run was handed to `after`. */
  const answerFor = async (over: Partial<AutoProfileDeps>, add = result) => {
    const { deps, state } = fakes(over);
    const later: Array<() => Promise<unknown>> = [];
    const answer = await addThenProfile(
      {
        addBottles: async () => add,
        planAutoProfile: (a, startedAt) => planAutoProfile(deps, a, startedAt),
        runAutoProfile: (a, plan) => runAutoProfile(deps, a, plan),
      },
      input,
      { enabled: true, later: (task) => void later.push(task), startedAt: T0 },
    );
    for (const task of later) await task();
    return { answer, handed: later.length, state };
  };

  it("answers first; the profile is only handed to `after`, never awaited by the add", async () => {
    const later: Array<() => Promise<unknown>> = [];
    let profiled = 0;
    const answer = await addThenProfile(
      {
        addBottles: async () => result,
        planAutoProfile: async () => started,
        runAutoProfile: async () => (profiled++, new Promise(() => {})), // never ends
      },
      input,
      { enabled: true, later: (task) => void later.push(task), startedAt: T0 },
    );
    expect(answer).toMatchObject({ vintageId: "v1", autoProfile: true, profileWriting: true });
    expect(profiled).toBe(0);
    expect(later).toHaveLength(1);
    void later[0]!();
    expect(profiled).toBe(1);
  });

  it("a wine new to the household: 'being written' is said, and the run really happens", async () => {
    const { answer, handed, state } = await answerFor({});
    expect(answer).toMatchObject({ autoProfile: true, profileWriting: true });
    expect(handed).toBe(1);
    expect(state.generated).toHaveLength(1);
  });

  it("no consent for wine information: the answer says nothing, so the client asks as before (refused for free)", async () => {
    const { answer, handed } = await answerFor({ consented: async () => false });
    expect(answer).not.toHaveProperty("autoProfile");
    expect(answer).not.toHaveProperty("profileWriting");
    expect(handed).toBe(0);
  });

  it("not the wine's first bottles, a replay, or past the ceiling: the client does not pay unasked, and nothing is said to be written", async () => {
    const burst = Array.from({ length: 6 }, (_, i) => ({
      householdId: "h1",
      vintageId: `v${i}`,
      at: at(i),
    }));
    for (const [over, add] of [
      [{ bottlesOf: async () => 2 }, result],
      [{}, { ...result, replayed: true }],
      [{ firstsSince: async () => burst }, { ...result, vintageId: "v5" }],
    ] as Array<[Partial<AutoProfileDeps>, AddBottlesResult]>) {
      const { answer, handed, state } = await answerFor(over, add);
      expect(answer).toMatchObject({ autoProfile: true });
      expect(answer).not.toHaveProperty("profileWriting");
      expect(handed).toBe(0);
      expect(state.generated).toEqual([]);
    }
  });

  it("a decision that takes too long: the add answers anyway, nothing is started or said to be written", async () => {
    vi.useFakeTimers();
    try {
      const run = vi.fn();
      const pending = addThenProfile(
        {
          addBottles: async () => result,
          planAutoProfile: () =>
            new Promise((resolve) => setTimeout(() => resolve(started), 10_000)),
          runAutoProfile: run,
        },
        input,
        { enabled: true, later: (task) => void task(), startedAt: T0 },
      );
      await vi.advanceTimersByTimeAsync(AUTO_PROFILE.planMs + 1);
      const answer = await pending;
      expect(answer).toMatchObject({ autoProfile: true });
      expect(answer).not.toHaveProperty("profileWriting");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(run).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("switch off: nothing is handed on, and the answer does not tell the client the server writes it", async () => {
    const later = vi.fn();
    const plan = vi.fn();
    const answer = await addThenProfile(
      { addBottles: async () => result, planAutoProfile: plan, runAutoProfile: vi.fn() },
      input,
      { enabled: false, later, startedAt: T0 },
    );
    expect(later).not.toHaveBeenCalled();
    expect(plan).not.toHaveBeenCalled();
    expect(answer).not.toHaveProperty("autoProfile");
  });

  it("an add that fails is the add's error, and nothing is started", async () => {
    const later = vi.fn();
    await expect(
      addThenProfile(
        {
          addBottles: async () => {
            throw new DomainError("CONFLICT");
          },
          planAutoProfile: vi.fn(),
          runAutoProfile: vi.fn(),
        },
        input,
        { enabled: true, later, startedAt: T0 },
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(later).not.toHaveBeenCalled();
  });
});

// ---- The automatic mode of the real profile service: the same consent, claim and limit as a tap ----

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
  options: {
    stored?: InsightRow | null;
    answer?: AiResult<unknown>;
    mayUse?: boolean;
    /** The person's active household, per look (the last one repeats). */
    active?: string[];
  } = {},
) {
  const spend = memorySpendClaims();
  const calls: Array<{ requireHold?: boolean; webSearch?: boolean; user?: string }> = [];
  const slept: number[] = [];
  const looks = [...(options.active ?? ["h1"])];
  const household = async () => ({
    id: looks.length > 1 ? looks.shift()! : looks[0]!,
    currency: "EUR",
  });
  const repo = {
    getInsight: vi.fn(async () => ({ row: options.stored ?? null })),
    listTexts: vi.fn(async () => null),
    saveInsight: vi.fn(async () => true),
    listValuations: vi.fn(async () => []),
    getPriceMiss: vi.fn(async () => null),
    getShared: vi.fn(async () => ({ eligible: false, profile: null })),
  } as unknown as InsightsRepository;
  const answer = options.answer ?? { ok: true as const, value: raw, usage };
  const llm: LlmProvider = {
    mayUse: async () => options.mayUse ?? true,
    generateObject: (async (req: {
      parse: (v: unknown) => unknown;
      webSearch?: boolean;
      requireHold?: boolean;
    }) => {
      calls.push(req);
      return answer.ok
        ? { ...answer, value: req.parse(answer.value), usage: { webSearchCalls: 1, ...usage } }
        : answer;
    }) as LlmProvider["generateObject"],
  };
  const service = createInsightsService({
    repo,
    household,
    vintage: async () => detail,
    locale: async () => "en",
    llm,
    spendClaims: spend.claims,
    spend: async () => {},
    sleep: async (ms) => void slept.push(ms),
    now: () => new Date(T0),
    recordUsage: async () => {},
    ...over,
  });
  const automatic = (deps: Partial<AutoProfileDeps> = {}, startedAt = T0) =>
    profileAfterAdd(
      {
        ...fakes().deps,
        reuse: async (id, householdId) =>
          (await service.reuse(id, { householdId })).insight !== null,
        generate: async (id, householdId, deadline) =>
          void (await service.generate(id, { automatic: true, householdId, deadline })),
        ...deps,
      },
      added(),
      startedAt,
    );
  return { service, repo, calls, slept, spend, automatic };
}

describe("the automatic profile goes through what a tap goes through, and more strictly", () => {
  it("a new wine: one call, which requires a held budget, checked and kept", async () => {
    const { calls, repo, automatic } = profiles();
    expect(await automatic()).toBe("asked");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.requireHold).toBe(true);
    expect(repo.saveInsight).toHaveBeenCalledTimes(1);
  });

  it("is written, and looked for among the shared ones, in the language of the person who added it", async () => {
    for (const [locale, name] of [
      ["en", "English"],
      ["nl", "Dutch"],
    ] as const) {
      const { calls, repo, automatic } = profiles({ locale: async () => locale });
      expect(await automatic()).toBe("asked");
      expect(calls[0]!.user).toContain(`Language: ${name}\n`);
      const asked = vi.mocked(repo.getShared).mock.calls.map(([, language]) => language);
      expect(asked.length).toBeGreaterThan(0);
      expect(new Set(asked)).toEqual(new Set([locale]));
    }
  });

  it("the fallback after a failed search requires the hold as well; a tap requires none", async () => {
    const failed = { ok: false, kind: "unavailable", usage } as AiResult<unknown>;
    const auto = profiles({}, { answer: failed });
    expect(await auto.automatic()).toBe("stopped");
    expect(auto.calls.map((c) => c.requireHold)).toEqual([true, true]);
    const tap = profiles({}, { answer: failed });
    await tap.service.generate("v1").catch(() => {});
    expect(tap.calls.length).toBeGreaterThan(0);
    expect(tap.calls.every((c) => c.requireHold === undefined)).toBe(true);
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

  it("another household is active by the time it starts: nothing is read for, paid or kept in that one", async () => {
    const { calls, repo, service } = profiles({}, { active: ["h2"] });
    await expect(
      service.generate("v1", { automatic: true, householdId: "h1", deadline: T0 + 200_000 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(service.reuse("v1", { householdId: "h1" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(calls).toHaveLength(0);
    expect(repo.saveInsight).not.toHaveBeenCalled();
  });

  it("the person switched or left while the call ran: the answer is not kept anywhere", async () => {
    // looks: at the start, right before the call, and before keeping it
    const { calls, repo, service } = profiles({}, { active: ["h1", "h1", "h2"] });
    await expect(
      service.generate("v1", { automatic: true, householdId: "h1", deadline: T0 + 200_000 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(calls).toHaveLength(1);
    expect(repo.saveInsight).not.toHaveBeenCalled();
  });

  it("switched right before the call: nothing is sent", async () => {
    const { calls, repo, service } = profiles({}, { active: ["h1", "h2"] });
    await expect(
      service.generate("v1", { automatic: true, householdId: "h1", deadline: T0 + 200_000 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(calls).toHaveLength(0);
    expect(repo.saveInsight).not.toHaveBeenCalled();
  });

  it("switched while the research call ran and failed: the fallback is not sent", async () => {
    const failed = { ok: false, kind: "unavailable", usage } as AiResult<unknown>;
    const { calls, repo, service } = profiles({}, { answer: failed, active: ["h1", "h1", "h2"] });
    await expect(
      service.generate("v1", { automatic: true, householdId: "h1", deadline: T0 + 200_000 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(calls.map((c) => c.webSearch)).toEqual([true]);
    expect(repo.saveInsight).not.toHaveBeenCalled();
    // with the household unchanged the fallback is sent, as before
    const same = profiles({}, { answer: failed });
    await same.service
      .generate("v1", { automatic: true, householdId: "h1", deadline: T0 + 200_000 })
      .catch(() => {});
    expect(same.calls.map((c) => c.webSearch)).toEqual([true, undefined]);
  });

  it("the wine removed, or its last bottle gone, before the call: nothing is sent", async () => {
    const gone = new DomainError("NOT_FOUND");
    for (const second of [
      async () => ({ ...detail, bottles: [] }),
      async () => Promise.reject(gone),
    ]) {
      const looks = [async () => detail, second];
      const { calls, repo, service } = profiles({
        vintage: async () => (looks.length > 1 ? looks.shift()! : looks[0]!)(),
      });
      await expect(
        service.generate("v1", { automatic: true, householdId: "h1", deadline: T0 + 200_000 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(calls).toHaveLength(0);
      expect(repo.saveInsight).not.toHaveBeenCalled();
    }
  });

  it("a tap is not held to it: nothing is read again before it is paid for", async () => {
    const paidAtEachLook: number[] = [];
    const w: ReturnType<typeof profiles> = profiles({
      vintage: async () => (paidAtEachLook.push(w.calls.length), detail),
    });
    await w.service.generate("v1");
    expect(w.calls).toHaveLength(1);
    // the start; then, with the answer there, whether it is still the same wine before it is kept, and the page
    expect(paidAtEachLook).toEqual([0, 1, 1]);
  });

  it("a deadline too near for a whole call: no paid call is started", async () => {
    const { calls, service } = profiles();
    await expect(
      service.generate("v1", { automatic: true, householdId: "h1", deadline: T0 + 30_000 }),
    ).rejects.toBeInstanceOf(DomainError);
    expect(calls).toHaveLength(0);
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
    await service.generate("v1");
    expect(calls.length).toBeGreaterThan(0);
  });
});
