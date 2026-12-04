import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCAN_ALLOWANCE,
  MAX_INTRO_BATCHES,
  SCAN_ALLOWANCE_BOUNDS,
  SCAN_BATCH_LIMIT,
  SCAN_BATCH_RETAKES,
  SCAN_SESSION_PHOTOS,
  SCAN_MODES,
  parseIntroBatches,
  parseScanAllowance,
  scanAccessOf,
  scanAccessUnknown,
  scanAllowanceOf,
} from "./scan-plan";

describe("who may start a batch", () => {
  const free = { plan: "free", introAllowance: 0, batchesStarted: 0 } as const;

  it("knows three ways to scan, and a batch takes 20 photos", () => {
    expect(SCAN_MODES).toEqual(["single", "batch", "smart"]);
    expect(SCAN_BATCH_LIMIT).toBe(20);
    // and ten more may be taken out and taken again: 30 different photos per session on the server
    expect(SCAN_BATCH_RETAKES).toBe(10);
    expect(SCAN_SESSION_PHOTOS).toBe(30);
  });

  it("policy open: everyone may, whatever the plan or the count", () => {
    for (const plan of ["free", "premium"] as const)
      for (const batchesStarted of [0, 3, 10_000])
        expect(scanAccessOf({ plan, policy: "open", introAllowance: 0, batchesStarted })).toEqual({
          plan,
          bulk: { allowed: true, reason: null, introLeft: null },
          smart: { allowed: false, reason: "not_available" },
          batchLimit: 20,
        });
  });

  it("policy premium: Premium may, and has no intro count", () => {
    expect(
      scanAccessOf({ plan: "premium", policy: "premium", introAllowance: 2, batchesStarted: 9 })
        .bulk,
    ).toEqual({ allowed: true, reason: null, introLeft: null });
  });

  it("policy premium: a free household needs Premium when there is no intro allowance", () => {
    expect(scanAccessOf({ ...free, policy: "premium" }).bulk).toEqual({
      allowed: false,
      reason: "premium_required",
      introLeft: 0,
    });
  });

  it("policy premium: a free household may while intro batches are left, and sees how many", () => {
    const at = (batchesStarted: number) =>
      scanAccessOf({ plan: "free", policy: "premium", introAllowance: 3, batchesStarted }).bulk;
    expect(at(0)).toEqual({ allowed: true, reason: null, introLeft: 3 });
    expect(at(2)).toEqual({ allowed: true, reason: null, introLeft: 1 });
    expect(at(3)).toEqual({ allowed: false, reason: "premium_required", introLeft: 0 });
    expect(at(40)).toEqual({ allowed: false, reason: "premium_required", introLeft: 0 });
  });

  it("nonsense numbers never open the door", () => {
    for (const introAllowance of [Number.NaN, -1, Number.NEGATIVE_INFINITY, 0.9])
      expect(
        scanAccessOf({ plan: "free", policy: "premium", introAllowance, batchesStarted: 0 }).bulk
          .allowed,
        String(introAllowance),
      ).toBe(false);
    // an endless allowance is no allowance, and a huge one is capped
    expect(
      scanAccessOf({
        plan: "free",
        policy: "premium",
        introAllowance: Number.POSITIVE_INFINITY,
        batchesStarted: 0,
      }).bulk.allowed,
    ).toBe(false);
    expect(
      scanAccessOf({ plan: "free", policy: "premium", introAllowance: 1e9, batchesStarted: 0 }).bulk
        .introLeft,
    ).toBe(MAX_INTRO_BATCHES);
    // a count that cannot be read counts as nothing started, and a negative one never adds batches
    expect(
      scanAccessOf({ plan: "free", policy: "premium", introAllowance: 2, batchesStarted: -5 }).bulk
        .introLeft,
    ).toBe(2);
  });

  it("smart scan is never available", () => {
    for (const policy of ["open", "premium"] as const)
      for (const plan of ["free", "premium"] as const)
        expect(scanAccessOf({ plan, policy, introAllowance: 5, batchesStarted: 0 }).smart).toEqual({
          allowed: false,
          reason: "not_available",
        });
  });

  it("when the plan cannot be read: open stays open, premium stays shut", () => {
    expect(scanAccessUnknown("open").bulk).toEqual({
      allowed: true,
      reason: null,
      introLeft: null,
    });
    expect(scanAccessUnknown("premium").bulk).toEqual({
      allowed: false,
      reason: "unavailable",
      introLeft: null,
    });
  });
});

describe("the scan allowance", () => {
  it("is 200 an hour for both plans unless configured", () => {
    expect(DEFAULT_SCAN_ALLOWANCE).toEqual({ limit: 200, windowSeconds: 3600 });
    expect(scanAllowanceOf("free")).toEqual(DEFAULT_SCAN_ALLOWANCE);
    expect(scanAllowanceOf("premium")).toEqual(DEFAULT_SCAN_ALLOWANCE);
    expect(scanAllowanceOf("free", { premium: 300 })).toEqual(DEFAULT_SCAN_ALLOWANCE);
  });

  it("takes a configured number per plan, within bounds, always per hour", () => {
    expect(scanAllowanceOf("premium", { premium: 300 })).toEqual({
      limit: 300,
      windowSeconds: 3600,
    });
    expect(scanAllowanceOf("free", { free: 10, premium: 200 })).toEqual({
      limit: 10,
      windowSeconds: 3600,
    });
    expect(scanAllowanceOf("premium", { premium: 1e9 }).limit).toBe(SCAN_ALLOWANCE_BOUNDS.max);
  });

  it("ignores an override that is not a sane number: never unlimited, never zero", () => {
    for (const bad of [0, -3, 2.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(scanAllowanceOf("free", { free: bad }), String(bad)).toEqual(DEFAULT_SCAN_ALLOWANCE);
  });

  it("parses the setting fail-safe", () => {
    for (const raw of [
      undefined,
      null,
      "",
      "  ",
      "many",
      "unlimited",
      "-1",
      "0",
      "2.5",
      "1e9",
      "∞",
    ])
      expect(parseScanAllowance(raw), String(raw)).toBeUndefined();
    expect(parseScanAllowance(" 25 ")).toBe(25);
    expect(parseScanAllowance("1")).toBe(1);
    expect(parseScanAllowance("999999999")).toBe(SCAN_ALLOWANCE_BOUNDS.max);
  });

  it("parses the intro allowance fail-safe: nonsense gives no free batches", () => {
    for (const raw of [undefined, null, "", "a few", "-2", "1.5", "0"])
      expect(parseIntroBatches(raw), String(raw)).toBe(0);
    expect(parseIntroBatches(" 3 ")).toBe(3);
    expect(parseIntroBatches("5000")).toBe(MAX_INTRO_BATCHES);
  });
});
