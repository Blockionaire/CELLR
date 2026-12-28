import { describe, expect, it, vi } from "vitest";
import { AI_SHARE_USED, type VintageInsightView } from "@cellr/domain";
import { insightKey, insightPendingKey } from "@/features/insights/hooks";
import { ApiError } from "@/lib/api";
import { enrichmentCalls, outcomeOfError, outcomeOfView } from "./use-enrichment";

const V = "00000000-0000-4000-8000-000000000001";
const view = (over: Partial<VintageInsightView> = {}): VintageInsightView =>
  ({
    ready: true,
    insight: null,
    myValueCents: null,
    currency: "EUR",
    valuationsReady: true,
    valuation: null,
    valueHistory: [],
    nextValuationAt: null,
    ...over,
  }) as VintageInsightView;
const written = view({
  insight: { output: {}, model: "m", generatedAt: "2026-12-01T00:00:00Z" },
} as Partial<VintageInsightView>);

/** A query cache that only remembers what was put in it. */
function cache() {
  const data = new Map<string, unknown>();
  const invalidated: string[] = [];
  const history: Array<[string, unknown]> = [];
  return {
    data,
    invalidated,
    history,
    client: {
      setQueryData: ((key: readonly unknown[], value: unknown) => {
        data.set(JSON.stringify(key), value);
        history.push([JSON.stringify(key), value]);
        return value;
      }) as never,
      invalidateQueries: (async (filter: { queryKey: readonly unknown[] }) => {
        invalidated.push(JSON.stringify(filter.queryKey));
      }) as never,
    },
  };
}

describe("what a server answer means for the queue", () => {
  it("a profile is available; none is missing; not switched on is off", () => {
    expect(outcomeOfView(written)).toEqual({ kind: "available" });
    expect(outcomeOfView(view())).toEqual({ kind: "missing" });
    expect(outcomeOfView(view({ ready: false }))).toEqual({ kind: "off" });
  });

  it("names why a call failed", () => {
    expect(outcomeOfError(new ApiError("NETWORK", "", true))).toEqual({
      kind: "failed",
      reason: "offline",
    });
    expect(outcomeOfError(new ApiError("RATE_LIMITED", "", true))).toEqual({
      kind: "failed",
      reason: "limit",
    });
    // the AI away for a moment, or the platform budget used up: the same answer from the server
    expect(outcomeOfError(new ApiError("AI_UNAVAILABLE", "", true))).toEqual({
      kind: "failed",
      reason: "unavailable",
    });
    // the person's own share used up: known by its sentence, for how long
    expect(outcomeOfError(new ApiError("AI_UNAVAILABLE", AI_SHARE_USED.day, true))).toEqual({
      kind: "share-used",
      share: "day",
    });
    expect(outcomeOfError(new ApiError("AI_UNAVAILABLE", AI_SHARE_USED.month, true))).toEqual({
      kind: "share-used",
      share: "month",
    });
    // no AI configured at all
    expect(outcomeOfError(new ApiError("AI_UNAVAILABLE", "", false))).toEqual({ kind: "off" });
    // another request is writing it: the same code, but the AI is not away
    const beingAsked = "This is already being looked up. Look again in a minute.";
    expect(outcomeOfError(new ApiError("AI_UNAVAILABLE", beingAsked, true))).toEqual({
      kind: "running",
    });
    expect(outcomeOfError(new ApiError("NOT_FOUND", "", false))).toEqual({ kind: "gone" });
    expect(outcomeOfError(new ApiError("INTERNAL", "", true))).toEqual({
      kind: "failed",
      reason: "error",
    });
    expect(outcomeOfError(new ApiError("UNAUTHENTICATED", "", false))).toEqual({
      kind: "failed",
      reason: "error",
    });
    expect(outcomeOfError(new TypeError("x"))).toEqual({ kind: "failed", reason: "error" });
  });
});

describe("the queue's calls and the rest of the app", () => {
  it("a reused profile is put where the wine page reads it; the paid call is not made", async () => {
    const c = cache();
    const generate = vi.fn();
    const calls = enrichmentCalls(c.client, { reuse: async () => written, generate });
    expect(await calls.reuse(V)).toEqual({ kind: "available" });
    expect(c.data.get(JSON.stringify(insightKey(V)))).toBe(written);
    expect(c.invalidated).toEqual([JSON.stringify(["vintage", V])]);
    expect(generate).not.toHaveBeenCalled();
    // the free check never claims a profile is being written
    expect(c.data.has(JSON.stringify(insightPendingKey(V)))).toBe(false);
  });

  it("nothing to reuse leaves the wine page's copy alone", async () => {
    const c = cache();
    const calls = enrichmentCalls(c.client, { reuse: async () => view(), generate: vi.fn() });
    expect(await calls.reuse(V)).toEqual({ kind: "missing" });
    expect(c.data.size).toBe(0);
    expect(c.invalidated).toEqual([]);
  });

  it("while a profile is written the wine page is told, and told again when it is done", async () => {
    const c = cache();
    const calls = enrichmentCalls(c.client, {
      reuse: vi.fn(),
      generate: async () => {
        expect(c.data.get(JSON.stringify(insightPendingKey(V)))).toBe(true);
        return written;
      },
    });
    expect(await calls.generate(V)).toEqual({ kind: "available" });
    expect(c.data.get(JSON.stringify(insightPendingKey(V)))).toBe(false);
    expect(c.data.get(JSON.stringify(insightKey(V)))).toBe(written);
  });

  it.each([
    ["the limit", new ApiError("RATE_LIMITED", "", true), { kind: "failed", reason: "limit" }],
    ["no connection", new ApiError("NETWORK", "", true), { kind: "failed", reason: "offline" }],
    ["a crash", new Error("boom"), { kind: "failed", reason: "error" }],
  ])("after %s nothing says 'writing' for ever", async (_name, error, outcome) => {
    const c = cache();
    const calls = enrichmentCalls(c.client, {
      reuse: vi.fn(),
      generate: async () => {
        throw error;
      },
    });
    expect(await calls.generate(V)).toEqual(outcome);
    expect(c.history).toEqual([
      [JSON.stringify(insightPendingKey(V)), true],
      [JSON.stringify(insightPendingKey(V)), false],
    ]);
  });

  it("a failed free check is an outcome, never a rejection", async () => {
    const c = cache();
    const calls = enrichmentCalls(c.client, {
      reuse: async () => {
        throw new ApiError("INTERNAL", "", true);
      },
      generate: vi.fn(),
    });
    expect(await calls.reuse(V)).toEqual({ kind: "failed", reason: "error" });
  });
});
