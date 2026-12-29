import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { throttle } from "./photo-storage";

describe("refreshing the photo storage line", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks at once, then at most once per period: calls in between fold into one", () => {
    const run = vi.fn();
    const t = throttle(run, 30_000, () => Date.now());
    t.call();
    t.call();
    t.call();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(run).toHaveBeenCalledTimes(2);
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
});
