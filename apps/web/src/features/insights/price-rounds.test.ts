import type { PriceGapsView } from "@cellr/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import {
  answerOfError,
  clearPriceRounds,
  priceCalls,
  priceRoundsKey,
  priceRoundsOf,
} from "./price-rounds";

/** A `localStorage` in memory. */
function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

const SCOPE = "u1:h1";
const list = (over: Partial<PriceGapsView> = {}): PriceGapsView => ({
  householdId: "h1",
  offered: true,
  monthDoneUntil: null,
  wines: [
    { vintageId: "v1", bottles: 1 },
    { vintageId: "v2", bottles: 1 },
  ],
  withoutYear: 0,
  otherSize: 0,
  ...over,
});

beforeEach(() => vi.stubGlobal("window", {}));
afterEach(() => {
  clearPriceRounds(null);
  vi.unstubAllGlobals();
});

describe("what an error means for a round", () => {
  it("no answer may have been paid for; a refusal for someone else was not", () => {
    const of = (code: ConstructorParameters<typeof ApiError>[0]) =>
      answerOfError(new ApiError(code, "", false)).result;
    expect(of("NETWORK")).toBe("lost");
    expect([of("HOUSEHOLD_CHANGED"), of("PERSON_CHANGED"), of("UNAUTHENTICATED")]).toEqual([
      "left",
      "left",
      "left",
    ]);
    expect(of("INTERNAL")).toBe("failed");
    expect(answerOfError(new Error("?"))).toEqual({ result: "failed" });
  });
});

describe("the calls", () => {
  it("ask for one wine at a time, and never throw", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError("NETWORK", "", true));
    const calls = priceCalls("h1", { get: vi.fn(), post });
    expect(await calls.ask("v1")).toEqual({ result: "lost" });
    expect(post).toHaveBeenCalledWith("/cellar/prices", { vintageId: "v1" });
  });

  it("do not take the list of another household for this one's", async () => {
    const get = vi.fn().mockResolvedValue(list({ householdId: "h2" }));
    await expect(priceCalls("h1", { get, post: vi.fn() }).gaps()).rejects.toThrow();
  });
});

describe("the round of a person in a household", () => {
  it("is one for every screen, and tells them when prices were found", async () => {
    const storage = memory();
    const calls = { gaps: async () => list(), ask: async () => ({ result: "found" as const }) };
    const kept = priceRoundsOf(SCOPE, { storage, calls });
    expect(priceRoundsOf(SCOPE)).toBe(kept);
    const listener = vi.fn();
    kept.found.add(listener);
    vi.useFakeTimers();
    const round = kept.rounds.start();
    await vi.runAllTimersAsync();
    await round;
    vi.useRealTimers();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(kept.rounds.getView().round).toMatchObject({ found: 2 });
    expect([...storage.data.keys()]).toEqual([priceRoundsKey(SCOPE)]);
  });

  it("is gone after signing out, also what is still on its way, and nothing else is touched", async () => {
    const storage = memory({ other: "stays", [priceRoundsKey("u2:h9")]: "{}" });
    let answer: () => void = () => undefined;
    const ask = vi.fn(
      () => new Promise<{ result: "found" }>((r) => (answer = () => r({ result: "found" }))),
    );
    const { rounds } = priceRoundsOf(SCOPE, { storage, calls: { gaps: async () => list(), ask } });
    const round = rounds.start();
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    clearPriceRounds(storage);
    answer();
    await round;
    expect(ask).toHaveBeenCalledTimes(1);
    expect([...storage.data]).toEqual([["other", "stays"]]);
  });

  it("is never kept on the server", () => {
    vi.stubGlobal("window", undefined);
    expect(priceRoundsOf(SCOPE, { storage: null })).not.toBe(
      priceRoundsOf(SCOPE, { storage: null }),
    );
  });
});
