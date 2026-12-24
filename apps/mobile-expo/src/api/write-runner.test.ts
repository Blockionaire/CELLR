import { describe, expect, it, vi } from "vitest";
import { SessionEndedError, SignedOutError } from "../auth/tokens";
import { deferred } from "../test/fakes";
import { ApiError } from "./client";
import {
  createWrite,
  mayHaveHappened,
  sessionGone,
  unsettled,
  type WriteState,
} from "./write-runner";

/**
 * THE ONE WRITE RUNNER, with every rule of both runners it replaced (features/cellar/write.ts and
 * features/places/writes.ts keep their own tests over their adapters). These cover what only one side used to have,
 * now true for both: the cellar's rules with a refresh and a screen binding, the places' rules with a state and a
 * reset.
 */

const lost = () => new ApiError("NETWORK", "", true);
const refused = (message = "That bottle has already been opened.") =>
  new ApiError("CONFLICT", message, false);
const already = (error: unknown) =>
  error instanceof ApiError && error.serverMessage?.includes("already") ? "done" : undefined;

function bound(onScreen = () => true) {
  const refresh = vi.fn(async () => undefined);
  const changes: WriteState<string>[] = [];
  const write = createWrite<string>({
    refresh,
    current: onScreen,
    onChange: (s) => changes.push(s),
  });
  return { write, refresh, changes };
}

describe("an outcome that is still open", () => {
  it("is a write on its way or one that may have been done, not a refusal or an answer", async () => {
    const { write } = bound();
    expect(unsettled(write.state())).toBe(false);
    const gate = deferred<string>();
    const running = write.run(() => gate.promise);
    expect(unsettled(write.state())).toBe(true);
    gate.reject(lost());
    await running;
    expect(unsettled(write.state())).toBe(true);
    await write.run(() => Promise.resolve("done"));
    expect(unsettled(write.state())).toBe(false);
    write.reset();
    await write.run(() => Promise.reject(refused()));
    expect(unsettled(write.state())).toBe(false);
  });
});

describe("the one write runner", () => {
  describe("what used to be the places' rules only", () => {
    it("shows nothing, and goes back to idle, when the session ended or changed hands meanwhile", async () => {
      const { write, refresh, changes } = bound();
      await write.run(() => Promise.reject(lost())); // uncertain before: not shown to the next person either
      expect(await write.run(() => Promise.reject(new SignedOutError()))).toEqual({
        status: "dropped",
      });
      expect(write.state()).toEqual({ status: "idle" });
      expect(await write.run(() => Promise.reject(new SessionEndedError()), already)).toEqual({
        status: "dropped",
      });
      expect(changes.at(-1)).toEqual({ status: "idle" });
      expect(refresh).not.toHaveBeenCalled();
    });

    it("shows nothing when its screen went away while the write was on its way, done or failed", async () => {
      let onScreen = true;
      const { write } = bound(() => onScreen);
      const answer = deferred<string>();
      const done = write.run(() => answer.promise);
      onScreen = false;
      answer.resolve("ok");
      expect(await done).toEqual({ status: "dropped" });
      onScreen = true;
      const failing = deferred<string>();
      const failed = write.run(() => failing.promise);
      onScreen = false;
      failing.reject(lost());
      expect(await failed).toEqual({ status: "dropped" });
      expect(write.state()).toEqual({ status: "idle" });
    });

    it("refreshes once after a write went through, also after 'done already', and never after a failure", async () => {
      const { write, refresh } = bound();
      await write.run(() => Promise.reject(lost()), already);
      expect(refresh).not.toHaveBeenCalled();
      expect(await write.run(() => Promise.reject(refused()), already)).toMatchObject({
        status: "done",
        repeated: true,
      });
      expect(refresh).toHaveBeenCalledTimes(1);
      await write.run(async () => "ok");
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    it("counts a write that went through as done, even when the refresh after it fails", async () => {
      const write = createWrite<number>({ refresh: () => Promise.reject(lost()) });
      expect(await write.run(async () => 1)).toMatchObject({ status: "done", result: 1 });
      expect(write.state()).toMatchObject({ status: "done" });
    });

    it("says whether a request is on its way", async () => {
      const { write } = bound();
      const answer = deferred<string>();
      const first = write.run(() => answer.promise);
      expect(write.busy()).toBe(true);
      answer.resolve("ok");
      await first;
      expect(write.busy()).toBe(false);
    });
  });

  describe("what used to be the cellar's rules only", () => {
    it("stays uncertain after a later definite refusal, with a refresh and a screen binding too", async () => {
      const { write, refresh } = bound();
      await write.run(() => Promise.reject(lost()));
      expect(await write.run(() => Promise.reject(refused("Something else")))).toMatchObject({
        status: "failed",
        attempts: 2,
        uncertain: true,
      });
      expect(refresh).not.toHaveBeenCalled();
      await write.run(async () => "ok");
      expect(await write.run(() => Promise.reject(refused("Something else")))).toMatchObject({
        status: "failed",
        attempts: 4,
        uncertain: false, // certain again once one succeeded
      });
    });

    it("a double tap waits for the first and sends nothing, also after a reset; the old outcome is not shown", async () => {
      const { write, refresh, changes } = bound();
      const answer = deferred<string>();
      const send = vi.fn(() => answer.promise);
      const first = write.run(send);
      write.reset();
      const again = write.run(send);
      answer.resolve("ok");
      expect(await again).toBe(await first);
      expect(send).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1); // it went through: refreshed, just not shown
      expect(write.state()).toEqual({ status: "idle" });
      expect(changes.at(-1)).toEqual({ status: "idle" });
    });

    it("'done already' at the first attempt is a plain refusal", async () => {
      const { write } = bound();
      expect(await write.run(() => Promise.reject(refused()), already)).toMatchObject({
        status: "failed",
        uncertain: false,
      });
    });
  });

  it("reads the outcome of a failure the same way for every screen", () => {
    expect(mayHaveHappened(lost())).toBe(true);
    expect(mayHaveHappened(new ApiError("INTERNAL", "", true))).toBe(true);
    for (const code of [
      "CONFLICT",
      "NOT_FOUND",
      "FORBIDDEN",
      "VALIDATION",
      "RATE_LIMITED",
    ] as const)
      expect(mayHaveHappened(new ApiError(code, "", false))).toBe(false);
    expect(mayHaveHappened(new SignedOutError())).toBe(false);
    expect(sessionGone(new SignedOutError())).toBe(true);
    expect(sessionGone(new SessionEndedError())).toBe(true);
    expect(sessionGone(lost())).toBe(false);
  });
});
