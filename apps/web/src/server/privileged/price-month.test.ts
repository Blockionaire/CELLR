import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Row = {
  user_id: string;
  household_id: string | null;
  cost_usd_micro: number | null;
  cost_hold_usd_micro: number | null;
};
let rows: Row[] = [];
let error: unknown = null;
let there = true;
const asked: Record<string, unknown> = {};
const query = {
  select: () => query,
  eq: (column: string, value: unknown) => ((asked[column] = value), query),
  gte: (column: string, value: unknown) => ((asked[column] = value), query),
  or: (filter: string) => ((asked.or = filter), query),
  order: () => query,
  range: async (from: number, to: number) => ({
    data: error ? null : rows.slice(from, to + 1),
    error,
  }),
};
vi.mock("./client", () => ({
  createServiceClient: () => (there ? { from: () => query } : null),
}));

const { countUnrecordedLookUp, lookUpEstimateUsdMicro, readPriceMonth } =
  await import("./price-month");

const who = { householdId: "h1", userId: "u1" };
const now = new Date("2026-12-28T12:00:00Z");
const row = (cost: number | null, over: Partial<Row> = {}): Row => ({
  user_id: "u1",
  household_id: "h1",
  cost_usd_micro: cost,
  cost_hold_usd_micro: null,
  ...over,
});

beforeEach(() => {
  rows = [];
  error = null;
  there = true;
  vi.stubEnv("AI_PRICES_HOUSEHOLD_MONTHLY_USD", "2");
});
afterEach(() => vi.unstubAllEnvs());

describe("what a household may still look up this month", () => {
  it.each(["", "0", "-1", "a lot"])("is not decided by %j: then it is not offered", async (v) => {
    vi.stubEnv("AI_PRICES_HOUSEHOLD_MONTHLY_USD", v);
    expect(await readPriceMonth(who, now)).toEqual({ kind: "unset" });
  });

  it("reads this month's price look-ups of the household and of the person, in UTC", async () => {
    expect(await readPriceMonth(who, now)).toEqual({ kind: "room" });
    expect(asked).toEqual({
      task: "wine_valuation",
      at: "2026-12-01T00:00:00.000Z",
      or: "household_id.eq.h1,user_id.eq.u1",
    });
  });

  it("is done when one more look-up could cross the bound, until the first of the next month", async () => {
    const left = lookUpEstimateUsdMicro();
    rows = [row(2_000_000 - left)];
    expect(await readPriceMonth(who, now)).toEqual({ kind: "room" });
    rows = [row(2_000_000 - left + 1)];
    expect(await readPriceMonth(who, now)).toEqual({
      kind: "done",
      until: "2027-01-01T00:00:00.000Z",
    });
  });

  it("counts everyone of the household, and the person in every household", async () => {
    rows = [row(1_000_000), row(990_000, { user_id: "u2" })];
    expect((await readPriceMonth(who, now)).kind).toBe("done");
    rows = [row(1_000_000), row(990_000, { household_id: "h2" })];
    expect((await readPriceMonth(who, now)).kind).toBe("done");
    // Neither the household nor the person reached it.
    rows = [row(1_000_000, { user_id: "u2" }), row(900_000, { household_id: "h2" })];
    expect((await readPriceMonth(who, now)).kind).toBe("room");
  });

  it("counts an unknown cost as what was held for it, or as the estimate, never as nothing", async () => {
    rows = [row(null, { cost_hold_usd_micro: 1_990_000 })];
    expect((await readPriceMonth(who, now)).kind).toBe("done");
    rows = Array.from({ length: Math.ceil(2_000_000 / lookUpEstimateUsdMicro()) }, () => row(null));
    expect((await readPriceMonth(who, now)).kind).toBe("done");
  });

  it("counts a look-up whose row could not be written, for its month, household and person only", async () => {
    const usage = {
      model: "a model without a price",
      tokensIn: 1,
      tokensOut: 1,
      latencyMs: 1,
      reported: false,
      budgetHold: { id: "hold", estimateUsdMicro: 1_990_000 },
    };
    // A month no other test reads: what is counted here stays for as long as the process lives.
    const later = new Date("2027-03-10T12:00:00Z");
    countUnrecordedLookUp({ householdId: "h8", userId: "u8" }, usage, later);
    const kind = async (householdId: string, userId: string, at = later) =>
      (await readPriceMonth({ householdId, userId }, at)).kind;
    expect(await kind("h8", "u9")).toBe("done");
    expect(await kind("h9", "u8")).toBe("done");
    expect(await kind("h9", "u9")).toBe("room");
    expect(await kind("h8", "u8", new Date("2027-04-01T00:00:00Z"))).toBe("room");
  });

  it("reads past the first thousand rows", async () => {
    rows = Array.from({ length: 1500 }, () => row(1_300));
    expect((await readPriceMonth(who, now)).kind).toBe("done");
  });

  it("throws when it cannot be read", async () => {
    error = { code: "08006", message: "away" };
    await expect(readPriceMonth(who, now)).rejects.toBeTruthy();
    there = false;
    await expect(readPriceMonth(who, now)).rejects.toBeTruthy();
  });
});
