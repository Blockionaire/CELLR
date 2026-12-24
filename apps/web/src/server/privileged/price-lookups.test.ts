import { beforeEach, describe, expect, it, vi } from "vitest";
import { countPriceLookup, type PriceLookupCount } from "./price-lookups";
import { profileWrites } from "./server-calls";

const { rpc, state } = vi.hoisted(() => {
  const state = { answer: { data: null, error: null } as unknown, configured: true };
  return { state, rpc: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => state.answer) };
});
vi.mock("server-only", () => ({}));
vi.mock("./client", () => ({ createServiceClient: () => (state.configured ? { rpc } : null) }));

const log = vi.spyOn(console, "error").mockImplementation(() => {});
const answer = (code?: string) =>
  void (state.answer = { data: null, error: code ? { code, message: "x" } : null });

beforeEach(() => {
  rpc.mockClear();
  log.mockClear();
  state.configured = true;
  answer();
});

describe("counting how a price lookup ended (0090)", () => {
  const count: PriceLookupCount = {
    outcome: "none",
    reason: "other_size",
    vintageGiven: true,
    searches: 3,
    sources: 2,
  };

  it("sends words and numbers only", async () => {
    await countPriceLookup(count);
    await countPriceLookup({ ...count, outcome: "value", reason: null });
    expect(rpc.mock.calls).toEqual([
      [
        "count_price_lookup",
        {
          p_outcome: "none",
          p_reason: "other_size",
          p_vintage_given: true,
          p_searches: 3,
          p_sources: 2,
        },
      ],
      ["count_price_lookup", expect.objectContaining({ p_outcome: "value", p_reason: "-" })],
    ]);
  });

  it("never fails: a failed count is logged, a missing database step or client is not even that", async () => {
    answer("PGRST202");
    await countPriceLookup(count);
    state.configured = false;
    await countPriceLookup(count);
    expect(log).not.toHaveBeenCalled();
    state.configured = true;
    answer("57014");
    await countPriceLookup(count);
    rpc.mockRejectedValueOnce(new Error("connection reset"));
    await countPriceLookup(count);
    expect(log).toHaveBeenCalledTimes(2);
  });
});

describe("keeping that a lookup found no price (0090)", () => {
  const me = "aaaaaaaa-0000-4000-8000-000000000001";
  const question = "a".repeat(64);

  it("is written for this request's person, whom the database checks", async () => {
    expect(
      await profileWrites(me).recordPriceMiss("h", "v", { question, otherVintages: null }),
    ).toBe(true);
    expect(rpc).toHaveBeenCalledWith("record_valuation_miss", {
      p_actor: me,
      p_household_id: "h",
      p_vintage_id: "v",
      p_question: question,
    });
  });

  it("with what other vintages cost, and the pages that said so", async () => {
    const otherVintages = {
      cents: 1800,
      currency: "EUR",
      fromYear: 2018,
      toYear: 2020,
      sources: [
        { name: "A", url: "https://a.example/w" },
        { name: "B", url: "https://b.example/w", sizeUnknown: true as const },
      ],
    };
    await profileWrites(me).recordPriceMiss("h", "v", { question, otherVintages });
    expect(rpc).toHaveBeenCalledWith(
      "record_valuation_miss",
      expect.objectContaining({ p_other_vintages: otherVintages }),
    );
  });

  it("before the database step it is not kept, and any other failure is one", async () => {
    const write = () =>
      profileWrites(me).recordPriceMiss("h", "v", { question, otherVintages: null });
    answer("PGRST202");
    expect(await write()).toBe(false);
    answer("42501");
    await expect(write()).rejects.toBeTruthy();
  });
});
