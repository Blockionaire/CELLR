import { beforeEach, describe, expect, it, vi } from "vitest";

const insert = vi.fn<(row: Record<string, unknown>) => Promise<{ error: unknown }>>();
const release = vi.fn<(id: string) => Promise<void>>(async () => {});
const rpc =
  vi.fn<
    (name: string, args: Record<string, unknown>) => Promise<{ data?: unknown; error: unknown }>
  >();
let db: { from: () => { insert: typeof insert }; rpc: typeof rpc } | null = null;

vi.mock("./client", () => ({ createServiceClient: () => db }));
vi.mock("./ai-budget", () => ({ releaseAiBudget: (id: string) => release(id) }));
const logError = vi.fn();
const logWarn = vi.fn();
vi.mock("@/server/log", () => ({
  logError: (...a: unknown[]) => logError(...a),
  logWarn: (...a: unknown[]) => logWarn(...a),
}));
const unrecorded = vi.fn();
vi.mock("./price-month", () => ({ countUnrecordedLookUp: unrecorded }));

const { recordAiUsage } = await import("./ai-usage");

const entry = {
  userId: "u1",
  householdId: null,
  task: "sommelier_chat",
  status: "ok" as const,
  usage: {
    model: "gpt-4.1-mini",
    tokensIn: 1000,
    tokensOut: 100,
    latencyMs: 5,
    reported: true,
    budgetHold: { id: "hold-1", estimateUsdMicro: 9000 },
  },
};

beforeEach(() => {
  insert.mockReset();
  release.mockClear();
  unrecorded.mockClear();
  logError.mockClear();
  logWarn.mockClear();
  rpc.mockReset();
  db = { from: () => ({ insert }), rpc };
});

describe("a call that held room is settled in one step (0092)", () => {
  it("the usage and the hold go together, by the hold's id", async () => {
    rpc.mockResolvedValue({ error: null });
    await recordAiUsage(entry);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("ai_usage_settle", {
      p_hold: "hold-1",
      p_usage: expect.objectContaining({
        user_id: "u1",
        household_id: null,
        task: "sommelier_chat",
        status: "ok",
        tokens_in: 1000,
        cost_usd_micro: expect.any(Number) as number,
        cost_hold_usd_micro: null,
      }) as unknown,
    });
    expect(insert).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });

  it("an answer that got lost: the same once more, which changes nothing if the first arrived", async () => {
    rpc.mockResolvedValueOnce({ error: { code: "57014" } }).mockResolvedValueOnce({ error: null });
    await recordAiUsage(entry);
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(logError).not.toHaveBeenCalled();
  });

  it("twice refused: said in the log, and nothing is written past it, so the hold keeps counting", async () => {
    rpc.mockResolvedValue({ error: { code: "57014" } });
    await recordAiUsage(entry);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(logError).toHaveBeenCalledExactlyOnceWith("ai_usage_not_recorded", { code: "57014" });
    expect(insert).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });

  it("an answer that got lost, and then 'no such function': the older way could write it twice, so it is not taken", async () => {
    rpc
      .mockResolvedValueOnce({ error: { code: "57014" } })
      .mockResolvedValueOnce({ error: { code: "PGRST202" } });
    await recordAiUsage(entry);
    expect(insert).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledExactlyOnceWith("ai_usage_not_recorded", { code: "PGRST202" });
  });

  it("something INSIDE the function is missing: that is not 'no such function' either", async () => {
    const inner = { code: "42883", message: "function private.other(uuid) does not exist" };
    rpc.mockResolvedValue({ error: inner });
    await recordAiUsage(entry);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(insert).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledExactlyOnceWith("ai_usage_not_recorded", inner);
  });

  it("a price look-up without a row is counted for its household's month, once; with a row it is not", async () => {
    const lookUp = { ...entry, householdId: "h1", task: "wine_valuation" };
    for (const data of ["recorded", "repeated"]) {
      rpc.mockResolvedValue({ data, error: null });
      await recordAiUsage(lookUp);
    }
    // the first answer got lost, the second says that it had arrived
    rpc.mockReset();
    rpc
      .mockResolvedValueOnce({ error: { code: "57014" } })
      .mockResolvedValueOnce({ data: "repeated", error: null });
    await recordAiUsage(lookUp);
    expect(unrecorded).not.toHaveBeenCalled();

    let counted = 0;
    for (const answer of [
      { data: "no-hold", error: null },
      { data: "account-gone", error: null },
      { error: { code: "57014" } },
    ]) {
      rpc.mockReset();
      rpc.mockResolvedValue(answer);
      await recordAiUsage(entry);
      expect(unrecorded).toHaveBeenCalledTimes(counted);
      await recordAiUsage(lookUp);
      expect(unrecorded).toHaveBeenCalledTimes(++counted);
      expect(unrecorded).toHaveBeenLastCalledWith(lookUp, lookUp.usage);
    }
  });

  it("its hold was not there: said in the log, and not written a second time", async () => {
    rpc.mockResolvedValue({ data: "no-hold", error: null });
    await recordAiUsage(entry);
    expect(logWarn).toHaveBeenCalledExactlyOnceWith("ai_usage_without_hold", {
      task: "sommelier_chat",
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it("a call that held nothing is only written down", async () => {
    insert.mockResolvedValueOnce({ error: null });
    const { budgetHold, ...usage } = entry.usage;
    expect(budgetHold).toBeDefined();
    await recordAiUsage({ ...entry, usage });
    expect(rpc).not.toHaveBeenCalled();
    expect(insert).toHaveBeenCalledTimes(1);
  });
});

describe("before 0092: a budget hold is released only once the spending is durably recorded", () => {
  beforeEach(() => {
    rpc.mockResolvedValue({ error: { code: "PGRST202" } });
  });

  it("released after the row is written", async () => {
    insert.mockResolvedValueOnce({ error: null });
    await recordAiUsage(entry);
    expect(release).toHaveBeenCalledWith("hold-1");
  });

  it("kept when the write fails, so the held amount keeps counting as spent", async () => {
    insert.mockResolvedValueOnce({ error: { code: "57014", message: "timeout" } });
    await recordAiUsage(entry);
    expect(release).not.toHaveBeenCalled();
  });

  it("kept when the legacy retry fails too, and when there is no database at all", async () => {
    insert
      .mockResolvedValueOnce({ error: { code: "PGRST204" } })
      .mockResolvedValueOnce({ error: { code: "08006" } });
    await recordAiUsage(entry);
    db = null;
    await recordAiUsage(entry);
    expect(release).not.toHaveBeenCalled();
  });

  it("a price look-up whose row cannot be written is counted for its household's month, and no other task is", async () => {
    const lookUp = { ...entry, householdId: "h1", task: "wine_valuation" };
    insert.mockResolvedValue({ error: { code: "57014" } });
    await recordAiUsage(entry);
    expect(unrecorded).not.toHaveBeenCalled();
    await recordAiUsage(lookUp);
    expect(unrecorded).toHaveBeenCalledExactlyOnceWith(lookUp, lookUp.usage);
    insert.mockResolvedValue({ error: null });
    await recordAiUsage(lookUp);
    expect(unrecorded).toHaveBeenCalledTimes(1);
  });

  it("an unknown cost is written as NULL with its hold, never as 0", async () => {
    insert.mockResolvedValueOnce({ error: null });
    await recordAiUsage({ ...entry, usage: { ...entry.usage, reported: false } });
    expect(insert.mock.calls[0]?.[0]).toMatchObject({
      cost_usd_micro: null,
      cost_hold_usd_micro: 9000,
    });
  });
});
