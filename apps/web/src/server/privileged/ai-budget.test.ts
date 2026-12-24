import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
const log = { logError: vi.fn(), logWarn: vi.fn() };
const env = {
  dailyUsdMicro: 5_000_000 as number | null,
  monthlyUsdMicro: null as number | null,
  personDailyUsdMicro: 2_000_000 as number | null,
};
vi.mock("./client", () => ({ createServiceClient: () => ({ rpc }) }));
vi.mock("@/server/log", () => log);
vi.mock("@/server/env", () => ({ getAiBudgetEnv: () => env }));

const { holdAiBudgetFor } = await import("./ai-budget");
const called = () => rpc.mock.calls.map(([name]) => name);

beforeEach(() => {
  Object.assign(env, {
    dailyUsdMicro: 5_000_000,
    monthlyUsdMicro: null,
    personDailyUsdMicro: 2_000_000,
  });
  rpc.mockReset();
  log.logError.mockClear();
  log.logWarn.mockClear();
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
      p_person_daily: 2_000_000,
    });
  });

  it.each(["person", "total"])("used up (%s): no hold, and the log names nobody", async (whose) => {
    rpc.mockResolvedValue({ data: { refused: whose }, error: null });
    expect(await holdAiBudgetFor("u1", "wine_insight", 900, false)).toBeNull();
    expect(log.logWarn).toHaveBeenCalledWith("ai_budget_exhausted", {
      task: "wine_insight",
      limit: whose,
    });
  });

  it("no limit per person set: the total, as before", async () => {
    env.personDailyUsdMicro = null;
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
