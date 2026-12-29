import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { throttle, usedPercent } from "./photo-storage";

describe("refreshing the photo storage notice", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks at once, then at most once per period: calls in between fold into one", () => {
    const run = vi.fn();
    const t = throttle(run, 30_000, () => Date.now());
    t.call();
    expect(run).toHaveBeenCalledTimes(1);
    t.call();
    t.call();
    t.call();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(29_999);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    t.call();
    expect(run).toHaveBeenCalledTimes(3);
  });
  it("drops a call still waiting when the screen goes", () => {
    const run = vi.fn();
    const t = throttle(run, 30_000, () => Date.now());
    t.call();
    t.call();
    t.cancel();
    vi.advanceTimersByTime(60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("shows the share in whole percent, rounded down", () => {
    expect(usedPercent({ state: "notice", usedBytes: 799, limitBytes: 1000 })).toBe(79);
    expect(usedPercent({ state: "notice", usedBytes: 800, limitBytes: 1000 })).toBe(80);
    expect(usedPercent({ state: "full", usedBytes: 2000, limitBytes: 1000 })).toBe(100);
    expect(usedPercent({ state: "unknown", usedBytes: null, limitBytes: 1000 })).toBeNull();
  });
});
