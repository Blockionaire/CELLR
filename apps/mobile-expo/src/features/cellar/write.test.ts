import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { SessionEndedError, SignedOutError } from "../../auth/tokens";
import { deferred, settle } from "../../test/fakes";
import { createWriteRunner, type WriteState } from "./write";

const lost = () => new ApiError("NETWORK", "", true);
const refused = (message = "That bottle has already been opened.") =>
  new ApiError("CONFLICT", message, false);
const already = (error: unknown) =>
  error instanceof ApiError && error.serverMessage?.includes("already") ? "done" : undefined;

describe("one write, tried by the person", () => {
  it("sends once and says it is done", async () => {
    const changes: WriteState<string>[] = [];
    const runner = createWriteRunner<string>((s) => changes.push(s));
    const send = vi.fn(async () => "ok");
    expect(await runner.run(send)).toEqual({
      status: "done",
      attempts: 1,
      result: "ok",
      repeated: false,
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(changes.map((s) => s.status)).toEqual(["pending", "done"]);
  });

  it("never sends a second time while one is on its way: a double tap waits for the first", async () => {
    const runner = createWriteRunner<string>();
    const answer = deferred<string>();
    const send = vi.fn(() => answer.promise);
    const first = runner.run(send);
    const second = runner.run(send);
    answer.resolve("ok");
    expect(await first).toBe(await second);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not try again by itself: a failure stays until the person taps again", async () => {
    const runner = createWriteRunner<string>();
    const send = vi.fn(async () => Promise.reject(refused("Something else")));
    const state = await runner.run(send);
    await settle();
    expect(state).toMatchObject({ status: "failed", attempts: 1, uncertain: false });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("an attempt whose answer was lost stays uncertain, also after a later definite refusal", async () => {
    const runner = createWriteRunner<string>();
    expect(await runner.run(() => Promise.reject(lost()))).toMatchObject({
      status: "failed",
      uncertain: true,
    });
    expect(await runner.run(() => Promise.reject(refused("Something else")))).toMatchObject({
      status: "failed",
      attempts: 2,
      uncertain: true,
    });
  });

  it("after an uncertain attempt, 'done already' counts as done, and is said as a repeat", async () => {
    const runner = createWriteRunner<string>();
    await runner.run(() => Promise.reject(lost()), already);
    expect(await runner.run(() => Promise.reject(refused()), already)).toEqual({
      status: "done",
      attempts: 2,
      result: "done",
      repeated: true,
    });
  });

  it("'done already' at the first attempt is a plain refusal: nothing was sent before", async () => {
    const runner = createWriteRunner<string>();
    expect(await runner.run(() => Promise.reject(refused()), already)).toMatchObject({
      status: "failed",
      uncertain: false,
    });
  });

  it("shows nothing of a write whose session ended or changed hands while it was on its way", async () => {
    const changes: WriteState<string>[] = [];
    const runner = createWriteRunner<string>((s) => changes.push(s));
    await runner.run(() => Promise.reject(lost())); // "may have gone through", for the person before
    expect(await runner.run(() => Promise.reject(new SignedOutError()))).toEqual({
      status: "idle",
    });
    expect(runner.state()).toEqual({ status: "idle" });
    expect(changes.at(-1)).toEqual({ status: "idle" });
    expect(await runner.run(() => Promise.reject(new SessionEndedError()), already)).toEqual({
      status: "idle",
    });
  });

  it("after a reset, the old outcome is not shown and a new tap still waits for the request on its way", async () => {
    const changes: WriteState<string>[] = [];
    const runner = createWriteRunner<string>((s) => changes.push(s));
    const answer = deferred<string>();
    const send = vi.fn(() => answer.promise);
    const first = runner.run(send);
    runner.reset();
    const again = runner.run(send);
    answer.resolve("ok");
    await first;
    expect(await again).toBe(await first);
    expect(send).toHaveBeenCalledTimes(1);
    expect(runner.state()).toEqual({ status: "idle" });
    expect(changes.at(-1)).toEqual({ status: "idle" });
  });
});
