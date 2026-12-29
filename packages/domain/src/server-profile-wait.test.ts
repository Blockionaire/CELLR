import { describe, expect, it } from "vitest";
import {
  SERVER_PROFILE_FIRST_MS,
  SERVER_PROFILE_LATER_MS,
  SERVER_PROFILE_WAIT_MS,
  serverProfileAwaited,
  serverProfileWaitMs,
} from "./server-profile-wait";

describe("serverProfileWaitMs: often in the first minute, calmer after it, never after five minutes", () => {
  it("the first minute: every few seconds", () => {
    expect(serverProfileWaitMs(0)).toBe(SERVER_PROFILE_FIRST_MS);
    expect(serverProfileWaitMs(59_999)).toBe(SERVER_PROFILE_FIRST_MS);
  });

  it("after the first minute: calmer, until the wait is over", () => {
    expect(serverProfileWaitMs(60_000)).toBe(SERVER_PROFILE_LATER_MS);
    expect(serverProfileWaitMs(SERVER_PROFILE_WAIT_MS - 1)).toBe(SERVER_PROFILE_LATER_MS);
  });

  it("after five minutes, or with a time that makes no sense: no more reads", () => {
    expect(serverProfileWaitMs(SERVER_PROFILE_WAIT_MS)).toBeNull();
    expect(serverProfileWaitMs(Number.NaN)).toBeNull();
    expect(serverProfileWaitMs(Number.POSITIVE_INFINITY)).toBeNull();
    expect(serverProfileAwaited(SERVER_PROFILE_WAIT_MS)).toBe(false);
    expect(serverProfileAwaited(1_000)).toBe(true);
  });

  it("a clock that went back counts as the start: read soon", () => {
    expect(serverProfileWaitMs(-5_000)).toBe(SERVER_PROFILE_FIRST_MS);
  });

  it("reads at most about forty times in all", () => {
    let reads = 0;
    for (let at = 0, wait = serverProfileWaitMs(0); wait !== null; wait = serverProfileWaitMs(at)) {
      at += wait;
      reads += 1;
    }
    expect(reads).toBeLessThanOrEqual(45);
  });
});
