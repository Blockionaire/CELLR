import { describe, expect, it } from "vitest";
import type { BatchItem } from "../../scan/batch";
import { stopOver } from "../../scan/batch-item";
import { IN_ONE_PIECE, PART, partOf, partsOf } from "./batch-parts";

const items = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ key: `key-${i + 1}`, n: i + 1 }) as BatchItem);

describe("a long list in parts", () => {
  it("stays in one piece while it is short, and an empty one too", () => {
    for (const n of [0, 1, PART + 1, IN_ONE_PIECE]) expect(partsOf(items(n))).toEqual([items(n)]);
  });

  it("is in parts of twenty from there, with every photo in one of them, in order", () => {
    for (const n of [IN_ONE_PIECE + 1, 40, 150]) {
      const parts = partsOf(items(n));
      expect(parts.flat()).toEqual(items(n));
      expect(parts.slice(0, -1).every((part) => part.length === PART)).toBe(true);
      expect(parts.at(-1)!.length).toBeGreaterThan(0);
    }
    expect(partsOf(items(150))).toHaveLength(8);
  });

  it("knows the part a photo is in, and shows the first for one that is not there", () => {
    const parts = partsOf(items(150));
    expect([1, 20, 21, 150].map((n) => partOf(parts, `key-${n}`))).toEqual([0, 0, 1, 7]);
    expect(partOf(parts, "left-out")).toBe(0);
    expect(partOf(parts, undefined)).toBe(0);
  });
});

describe("whether what stopped a batch has passed", () => {
  const at = Date.UTC(2026, 11, 30, 23, 30);
  const HOUR = 3_600_000;

  it("the hour's allowance: at its time, and never when that is not known", () => {
    expect(stopOver({ reason: "limit", until: at }, at - 1)).toBe(false);
    expect(stopOver({ reason: "limit", until: at }, at)).toBe(true);
    expect(stopOver({ reason: "limit", until: null }, at)).toBe(false);
  });

  it("the AI: on the next day as the server counts them (UTC), the month's in the next month", () => {
    for (const share of ["day", null] as const) {
      expect(stopOver({ reason: "budget", share, since: at }, at + HOUR / 4)).toBe(false);
      expect(stopOver({ reason: "budget", share, since: at }, at + HOUR)).toBe(true);
    }
    expect(stopOver({ reason: "budget", share: "month", since: at }, at + HOUR)).toBe(false);
    expect(stopOver({ reason: "budget", share: "month", since: at }, at + 25 * HOUR)).toBe(true);
    // the clock was put back, or it was kept by an app that did not note when
    expect(stopOver({ reason: "budget", share: "day", since: at }, at - 48 * HOUR)).toBe(false);
    expect(stopOver({ reason: "budget", share: "day", since: null }, at)).toBe(false);
  });

  it("nothing else passes by itself", () => {
    for (const reason of ["consent", "refused", "unreached", "device", "resumed"] as const)
      expect(stopOver({ reason }, at)).toBe(false);
  });
});
