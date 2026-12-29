import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
const log = { logError: vi.fn(), logWarn: vi.fn() };
const env = {
  dailyUsdMicro: 5_000_000 as number | null,
  monthlyUsdMicro: null as number | null,
  personDailyUsdMicro: 2_000_000 as number | null,
  personMonthlyUsdMicro: 3_000_000 as number | null,
  personStartUsdMicro: 4_000_000 as number | null,
};
const removed = vi.fn<(id: string) => Promise<{ error: { code: string } | null }>>();
const from = () => ({ delete: () => ({ eq: (_: string, id: string) => removed(id) }) });
vi.mock("./client", () => ({ createServiceClient: () => ({ rpc, from }) }));
vi.mock("@/server/log", () => log);
vi.mock("@/server/env", () => ({ getAiBudgetEnv: () => env }));

const { holdAiBudgetFor, releaseAiBudget } = await import("./ai-budget");
const { withBudget, REQUIRED_HOLD_TIMEOUT_MS, budgetModeOf } = await import("@/server/ai/budget");
const called = () => rpc.mock.calls.map(([name]) => name);

beforeEach(() => {
  Object.assign(env, {
    dailyUsdMicro: 5_000_000,
    monthlyUsdMicro: null,
    personDailyUsdMicro: 2_000_000,
    personMonthlyUsdMicro: 3_000_000,
    personStartUsdMicro: 4_000_000,
  });
  rpc.mockReset();
  removed.mockReset();
  log.logError.mockClear();
  log.logWarn.mockClear();
});

describe("giving a hold back", () => {
  const failed = { error: { code: "57014" } };
  it("once, when that works", async () => {
    removed.mockResolvedValue({ error: null });
    await releaseAiBudget("h1");
    expect(removed.mock.calls).toEqual([["h1"]]);
  });
  it("tries once more, and says nothing when that works", async () => {
    removed.mockResolvedValueOnce(failed).mockResolvedValueOnce({ error: null });
    await releaseAiBudget("h1");
    expect(removed.mock.calls).toEqual([["h1"], ["h1"]]);
    expect(log.logWarn).not.toHaveBeenCalled();
  });
  it("twice is enough: the call it belongs to does not fail because of it", async () => {
    removed.mockResolvedValue(failed);
    await releaseAiBudget("h1");
    expect(removed).toHaveBeenCalledTimes(2);
    expect(log.logWarn).toHaveBeenCalledExactlyOnceWith("ai_budget_release_failed", {
      code: "57014",
    });
  });
});

describe("the AI budget of one person", () => {
  it("asks for the person's share and the total in one step", async () => {
    rpc.mockResolvedValue({ data: { hold: "h1" }, error: null });
    expect(await holdAiBudgetFor("u1", "wine_insight", 900, false)).toBe("h1");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("ai_budget_hold_for", {
      p_task: "wine_insight",
      p_estimate: 900,
      p_daily: 5_000_000,
      p_monthly: null,
      p_user: "u1",
      // four fifths: the rest of the day and the month is kept for reading labels
      p_person_daily: 1_600_000,
      p_person_monthly: 2_400_000,
      p_person_start: 4_000_000,
    });
  });

  it.each(["label_extraction", "purchase_check"])(
    "reading a label (%s) may use all of it, so scanning is the last to stop",
    async (task) => {
      rpc.mockResolvedValue({ data: { hold: "h1" }, error: null });
      await holdAiBudgetFor("u1", task, 900, false);
      expect(rpc.mock.calls[0]![1]).toMatchObject({
        p_person_daily: 2_000_000,
        p_person_monthly: 3_000_000,
        p_person_start: 4_000_000,
      });
    },
  );

  it("only the day, or only the month, set: the other is no limit", async () => {
    rpc.mockResolvedValue({ data: { hold: "h1" }, error: null });
    env.personMonthlyUsdMicro = null;
    env.personStartUsdMicro = null;
    await holdAiBudgetFor("u1", "label_extraction", 900, false);
    expect(rpc.mock.calls[0]![1]).toMatchObject({
      p_person_daily: 2_000_000,
      p_person_monthly: null,
      p_person_start: null,
    });
    Object.assign(env, { personDailyUsdMicro: null, personMonthlyUsdMicro: 3_000_000 });
    await holdAiBudgetFor("u1", "label_extraction", 900, false);
    expect(rpc.mock.calls[1]![1]).toMatchObject({
      p_person_daily: null,
      p_person_monthly: 3_000_000,
    });
  });

  it.each([
    ["person-day", { share: "day" }],
    ["person-month", { share: "month" }],
    ["total", null],
  ])("used up (%s): no hold, whose it was, and the log names nobody", async (whose, answer) => {
    rpc.mockResolvedValue({ data: { refused: whose }, error: null });
    expect(await holdAiBudgetFor("u1", "wine_insight", 900, false)).toEqual(answer);
    expect(log.logWarn).toHaveBeenCalledWith("ai_budget_exhausted", {
      task: "wine_insight",
      limit: whose,
    });
  });

  it("no limit per person set: the total, as before", async () => {
    // a start alone limits nothing
    Object.assign(env, { personDailyUsdMicro: null, personMonthlyUsdMicro: null });
    rpc.mockResolvedValue({ data: "h2", error: null });
    expect(await holdAiBudgetFor("u1", "wine_insight", 900, false)).toBe("h2");
    expect(called()).toEqual(["ai_budget_hold"]);
  });

  it("the migration is not applied yet: the total, said once", async () => {
    rpc.mockImplementation(async (name) =>
      name === "ai_budget_hold"
        ? { data: "h3", error: null }
        : { data: null, error: { code: "PGRST202", message: "not found" } },
    );
    expect(await holdAiBudgetFor("u1", "wine_insight", 900, false)).toBe("h3");
    expect(await holdAiBudgetFor("u1", "wine_insight", 900, false)).toBe("h3");
    expect(log.logWarn).toHaveBeenCalledTimes(1);
  });

  it("a share per person is not a total: a task that needs one is still told there is none", async () => {
    env.dailyUsdMicro = null;
    rpc.mockResolvedValue({ data: { hold: "h4" }, error: null });
    await holdAiBudgetFor("u1", "purchase_check", 900, true).catch(() => null);
    expect(called()).not.toContain("ai_budget_hold_for");
    await holdAiBudgetFor("u1", "wine_insight", 900, false);
    expect(called()).toContain("ai_budget_hold_for");
  });

  it("any other failure is an error, not a yes", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "timeout" } });
    await expect(holdAiBudgetFor("u1", "wine_insight", 900, false)).rejects.toBeTruthy();
    rpc.mockResolvedValue({ data: {}, error: null });
    await expect(holdAiBudgetFor("u1", "wine_insight", 900, false)).rejects.toThrow("unexpected");
  });
});

describe("a call that requires a hold (the automatic wine profile, A5): the real wrapper, never fail-open", () => {
  const profile = (requireHold: boolean) => ({
    task: "wine_insight" as const,
    model: "chat" as const,
    system: "s",
    user: "u",
    schemaName: "wine_insight",
    jsonSchema: {},
    parse: (v: unknown) => v,
    maxOutputTokens: 1200,
    timeoutMs: 60_000,
    webSearch: true,
    maxSearches: 2,
    ...(requireHold ? { requireHold: true } : {}),
  });
  const ask = async (requireHold: boolean, keep?: (work: Promise<void>) => void) => {
    let calls = 0;
    // exactly as getLlmProvider puts them together (server/ai/index.ts)
    const llm = withBudget(
      {
        async generateObject<T>() {
          calls += 1;
          return {
            ok: true as const,
            value: {} as T,
            usage: { model: "m", tokensIn: 1, tokensOut: 1, latencyMs: 1 },
          };
        },
      },
      () => ({ model: "gpt-6-luna", maxOutputTokens: 3200 }),
      (task, estimate, need) =>
        holdAiBudgetFor(
          "u1",
          task,
          estimate,
          budgetModeOf(task) === "closed" || need?.person === true,
          need?.person === true,
        ),
      releaseAiBudget,
      keep,
    );
    const result = await llm.generateObject(profile(requireHold));
    return { calls, result };
  };

  it("with the person's share and the total held: the call is made", async () => {
    rpc.mockResolvedValue({ data: { hold: "h1" }, error: null });
    expect((await ask(true)).calls).toBe(1);
    expect(called()).toEqual(["ai_budget_hold_for"]);
  });

  it("no budget configured at all, or no share per person: no call", async () => {
    for (const unset of [
      { dailyUsdMicro: null, monthlyUsdMicro: null },
      { personDailyUsdMicro: null, personMonthlyUsdMicro: null },
    ]) {
      Object.assign(env, unset);
      rpc.mockResolvedValue({ data: { hold: "h1" }, error: null });
      const { calls, result } = await ask(true);
      expect(calls).toBe(0);
      expect(result).toMatchObject({ ok: false, kind: "budget" });
    }
  });

  it("the budget function fails, is missing (0092 not taken) or rejects: no call", async () => {
    for (const answer of [
      Promise.resolve({ data: null, error: { code: "57014", message: "timeout" } }),
      Promise.resolve({ data: null, error: { code: "PGRST202", message: "missing" } }),
      Promise.reject(new Error("network")),
    ]) {
      rpc.mockReset();
      answer.catch(() => {});
      rpc.mockReturnValue(answer);
      const { calls, result } = await ask(true);
      expect(calls).toBe(0);
      expect(result).toMatchObject({ ok: false, kind: "budget" });
    }
  });

  it("no answer in time: no call", async () => {
    vi.useFakeTimers();
    try {
      rpc.mockReturnValue(new Promise(() => {}));
      const pending = ask(true);
      await vi.advanceTimersByTimeAsync(REQUIRED_HOLD_TIMEOUT_MS + 1);
      const { calls, result } = await pending;
      expect(calls).toBe(0);
      expect(result).toMatchObject({ ok: false, kind: "budget" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a hold that the database still takes at 6 s: no call, and the hold is given back, so it is not charged", async () => {
    vi.useFakeTimers();
    try {
      removed.mockResolvedValue({ error: null });
      rpc.mockReturnValue(
        new Promise((resolve) =>
          setTimeout(() => resolve({ data: { hold: "late-1" }, error: null }), 6_000),
        ),
      );
      const pending = ask(true);
      await vi.advanceTimersByTimeAsync(REQUIRED_HOLD_TIMEOUT_MS + 1);
      const { calls, result } = await pending;
      expect(calls).toBe(0);
      expect(result).toMatchObject({ ok: false, kind: "budget", usage: { notSent: true } });
      expect(removed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(removed.mock.calls).toEqual([["late-1"]]);
      expect(log.logWarn).toHaveBeenCalledWith("ai_budget_hold_late", { task: "wine_insight" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("the give-back of a late hold is handed to the platform to keep alive, and ends once it is given back", async () => {
    vi.useFakeTimers();
    try {
      let finish: (value: { error: null }) => void = () => {};
      removed.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      rpc.mockReturnValue(
        new Promise((resolve) =>
          setTimeout(() => resolve({ data: { hold: "late-2" }, error: null }), 6_000),
        ),
      );
      const kept: Promise<void>[] = [];
      const pending = ask(true, (work) => kept.push(work));
      await vi.advanceTimersByTimeAsync(REQUIRED_HOLD_TIMEOUT_MS + 1);
      expect((await pending).calls).toBe(0);
      expect(kept).toHaveLength(1);
      let done = false;
      void kept[0]!.then(() => (done = true));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(removed.mock.calls).toEqual([["late-2"]]);
      expect(done).toBe(false);
      finish({ error: null });
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("an answer in time hands nothing to keep alive", async () => {
    rpc.mockResolvedValue({ data: { hold: "h1" }, error: null });
    const kept: Promise<void>[] = [];
    expect((await ask(true, (work) => kept.push(work))).calls).toBe(1);
    expect(kept).toEqual([]);
  });

  it("a refusal that arrives late gives nothing back (there is no hold)", async () => {
    vi.useFakeTimers();
    try {
      rpc.mockReturnValue(
        new Promise((resolve) =>
          setTimeout(() => resolve({ data: { refused: "total" }, error: null }), 6_000),
        ),
      );
      const pending = ask(true);
      await vi.advanceTimersByTimeAsync(6_001);
      expect((await pending).calls).toBe(0);
      expect(removed).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a person's own tap is unchanged: a budget that cannot be checked still lets it go ahead", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "timeout" } });
    expect((await ask(false)).calls).toBe(1);
  });
});
