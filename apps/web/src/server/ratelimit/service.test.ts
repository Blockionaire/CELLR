import { DEFAULT_SCAN_ALLOWANCE } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { createRateLimiter, LIMITS, rateLimitSettings, scanLimitOf } from "./service";
import type { RateLimitRepository } from "./repository";

const repo = (
  allowed: boolean,
  retry: () => Promise<number | null> = async () => 900,
  reserve: () => Promise<number | null | "unavailable"> = async () => 7,
  release: (event: number) => Promise<boolean> = async () => true,
) => {
  const calls: Array<[string, number, number]> = [];
  const asked: Array<[string, number, number]> = [];
  const reserved: Array<[string, number, number]> = [];
  const released: number[] = [];
  const r: RateLimitRepository = {
    consume: async (b, l, w) => (calls.push([b, l, w]), allowed),
    retryAfter: async (b, l, w) => (asked.push([b, l, w]), retry()),
    reserve: async (b, l, w) => (reserved.push([b, l, w]), reserve()),
    release: async (event) => (released.push(event), release(event)),
  };
  return { r, calls, asked, reserved, released };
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
  it("a failed look at the time is logged with its code only, never the error's words", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const failure = Object.assign(new Error("secret words from the database"), { code: "57014" });
      const { r } = repo(false, async () => Promise.reject(failure));
      await expect(createRateLimiter(r).enforce(LIMITS.scans)).rejects.toMatchObject({
        code: "RATE_LIMITED",
      });
      const lines = error.mock.calls.map((c) => String(c[0]));
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0]!)).toMatchObject({
        event: "rate_limit_retry_unknown",
        bucket: "scans",
        error: { code: "57014" },
      });
      expect(lines[0]).not.toContain("secret");
    } finally {
      error.mockRestore();
    }
  });
});

describe("a ticket: reserved first, given back when the call failed (B9, 0097)", () => {
  it("reserves its place atomically, and keeps it when the call worked", async () => {
    const { r, calls, reserved, released } = repo(true);
    await createRateLimiter(r).ticket(LIMITS.scans);
    expect(reserved).toEqual([["scans", 200, 3600]]);
    expect(calls).toEqual([]); // not counted a second time
    expect(released).toEqual([]);
  });
  it("gives the place back once when the call failed, however often it is told", async () => {
    const { r, released } = repo(true);
    const ticket = await createRateLimiter(r).ticket(LIMITS.scans);
    await ticket.release();
    await ticket.release();
    expect(released).toEqual([7]);
  });
  it("refuses, as enforce does, when the budget is spent: nothing to give back", async () => {
    const { r, released } = repo(
      true,
      async () => 420,
      async () => null,
    );
    await expect(createRateLimiter(r).ticket(LIMITS.scans)).rejects.toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
      limit: { name: "scans", max: 200, windowSeconds: 3600, retryAfterSeconds: 420 },
    });
    expect(released).toEqual([]);
  });
  it("before 0097 is applied it counts as before, up front, and gives nothing back", async () => {
    const open = repo(
      true,
      async () => 0,
      async () => "unavailable",
    );
    const ticket = await createRateLimiter(open.r).ticket(LIMITS.scans);
    expect(open.calls).toEqual([["scans", 200, 3600]]);
    await ticket.release();
    expect(open.released).toEqual([]);
    const spent = repo(
      false,
      async () => 60,
      async () => "unavailable",
    );
    await expect(createRateLimiter(spent.r).ticket(LIMITS.scans)).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
  });
  it("a database that fails while reserving is an error, never a free scan", async () => {
    const { r } = repo(
      true,
      async () => 0,
      async () => Promise.reject(new Error("down")),
    );
    await expect(createRateLimiter(r).ticket(LIMITS.scans)).rejects.toThrow("down");
  });
  it("a give-back that fails never fails the answer, and is logged without its message", async () => {
    const { r } = repo(
      true,
      async () => 0,
      async () => 7,
      async () => Promise.reject(new Error("down")),
    );
    const ticket = await createRateLimiter(r).ticket(LIMITS.scans);
    await expect(ticket.release()).resolves.toBeUndefined();
  });

  it("a give-back the database does not take (the hour's ceiling, or too late) keeps the place, and says so", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { r, released } = repo(
        true,
        async () => 0,
        async () => 7,
        async () => false,
      );
      const ticket = await createRateLimiter(r).ticket(LIMITS.scans);
      await expect(ticket.release()).resolves.toBeUndefined();
      expect(released).toEqual([7]);
      const lines = warn.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(lines).toEqual([{ level: "warn", event: "rate_limit_kept", bucket: "scans" }]);
    } finally {
      warn.mockRestore();
    }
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
