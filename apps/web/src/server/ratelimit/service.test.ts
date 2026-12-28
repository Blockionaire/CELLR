import { DEFAULT_SCAN_ALLOWANCE } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { createRateLimiter, LIMITS, rateLimitSettings, scanLimitOf } from "./service";
import type { RateLimitRepository } from "./repository";

const repo = (allowed: boolean, retry: () => Promise<number | null> = async () => 900) => {
  const calls: Array<[string, number, number]> = [];
  const asked: Array<[string, number, number]> = [];
  const r: RateLimitRepository = {
    consume: async (b, l, w) => (calls.push([b, l, w]), allowed),
    retryAfter: async (b, l, w) => (asked.push([b, l, w]), retry()),
  };
  return { r, calls, asked };
};

describe("rate limiter", () => {
  it("passes the bucket, limit and window straight to the store", async () => {
    const { r, calls, asked } = repo(true);
    await createRateLimiter(r).enforce(LIMITS.events);
    expect(calls).toEqual([["events", 120, 60]]);
    expect(asked).toEqual([]); // nothing extra is read while the call is allowed
  });
  it("throws a retryable RATE_LIMITED once the budget is spent, saying which limit and when", async () => {
    const { r, asked } = repo(false);
    await expect(createRateLimiter(r).enforce(LIMITS.uploads)).rejects.toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
      limit: { name: "uploads", max: 500, windowSeconds: 3600, retryAfterSeconds: 900 },
    });
    expect(asked).toEqual([["uploads", 500, 3600]]);
  });
  it("still refuses when the time cannot be read, and says null", async () => {
    for (const retry of [async () => null, async () => Promise.reject(new Error("down"))]) {
      const { r } = repo(false, retry);
      await expect(createRateLimiter(r).enforce(LIMITS.scans)).rejects.toMatchObject({
        code: "RATE_LIMITED",
        limit: { name: "scans", retryAfterSeconds: null },
      });
    }
  });
});

describe("a ticket: counted only when the call worked (B9)", () => {
  it("looks without counting, and counts once when the call worked", async () => {
    const { r, calls, asked } = repo(true, async () => 0);
    const ticket = await createRateLimiter(r).ticket(LIMITS.scans);
    expect(asked).toEqual([["scans", 200, 3600]]);
    expect(calls).toEqual([]); // nothing counted yet
    await ticket.count();
    await ticket.count(); // once, however often it is told
    expect(calls).toEqual([["scans", 200, 3600]]);
  });
  it("a call that failed is never told to count, so it is never counted", async () => {
    const { r, calls } = repo(true, async () => 0);
    await createRateLimiter(r).ticket(LIMITS.scans);
    expect(calls).toEqual([]);
  });
  it("refuses, as enforce does, when the budget is already spent", async () => {
    const { r, calls } = repo(true, async () => 420);
    await expect(createRateLimiter(r).ticket(LIMITS.scans)).rejects.toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
      limit: { name: "scans", max: 200, windowSeconds: 3600, retryAfterSeconds: 420 },
    });
    expect(calls).toEqual([]);
  });
  it("when the store cannot tell, the call is counted up front as before: never more open", async () => {
    for (const retry of [async () => null, async () => Promise.reject(new Error("down"))]) {
      const open = repo(true, retry);
      const ticket = await createRateLimiter(open.r).ticket(LIMITS.scans);
      expect(open.calls).toEqual([["scans", 200, 3600]]);
      await ticket.count();
      expect(open.calls).toHaveLength(1); // not twice
      const spent = repo(false, retry);
      await expect(createRateLimiter(spent.r).ticket(LIMITS.scans)).rejects.toMatchObject({
        code: "RATE_LIMITED",
      });
    }
  });
  it("counting never fails the call that already worked", async () => {
    const full = repo(false, async () => 0); // filled up by calls at the same moment
    await expect(
      (await createRateLimiter(full.r).ticket(LIMITS.scans)).count(),
    ).resolves.toBeUndefined();
    const broken: RateLimitRepository = {
      consume: async () => Promise.reject(new Error("down")),
      retryAfter: async () => 0,
    };
    await expect(
      (await createRateLimiter(broken).ticket(LIMITS.scans)).count(),
    ).resolves.toBeUndefined();
  });
});

describe("the limits a person digitising a cellar meets", () => {
  it("are 200 label readings, 500 uploads and 40 profiles an hour", () => {
    expect(LIMITS.scans).toEqual({ bucket: "scans", limit: 200, windowSeconds: 3600 });
    expect(LIMITS.uploads).toEqual({ bucket: "uploads", limit: 500, windowSeconds: 3600 });
    expect(LIMITS.insights).toEqual({ bucket: "insights", limit: 40, windowSeconds: 3600 });
  });
  it("keep the scan limit and the default scan allowance as one number", () => {
    expect(LIMITS.scans.limit).toBe(DEFAULT_SCAN_ALLOWANCE.limit);
    expect(scanLimitOf(DEFAULT_SCAN_ALLOWANCE)).toEqual(LIMITS.scans);
  });
});

describe("the limits shown to an admin", () => {
  it("lists every limit once, with the scan allowance per plan, all from code by default", () => {
    const rows = rateLimitSettings({ scanAllowances: {} });
    // Equal for both plans: one bucket, one row.
    expect(rows.filter((r) => r.bucket === "scans")).toEqual([
      { bucket: "scans", limit: 200, windowSeconds: 3600, source: "code" },
    ]);
    expect(rows.find((r) => r.bucket === "uploads")).toMatchObject({ limit: 500, source: "code" });
    expect(rows.find((r) => r.bucket === "insights")).toMatchObject({ limit: 40, source: "code" });
    expect(rows).toHaveLength(Object.keys(LIMITS).length);
    expect(rows.every((r) => r.source === "code")).toBe(true);
  });

  it("names the setting that changed a number, never its value", () => {
    const rows = rateLimitSettings({ scanAllowances: { premium: 300 } });
    expect(rows.find((r) => r.plan === "premium")).toMatchObject({
      limit: 300,
      source: "CELLR_SCAN_ALLOWANCE_PREMIUM",
    });
    expect(rows.find((r) => r.plan === "free")).toMatchObject({ limit: 200, source: "code" });
  });
});
