import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signInMessage } from "../ui/copy";
import { SignInError } from "./auth-errors";
import { createResendWait, requestCode, RESEND_SECONDS } from "./resend";
import { createSignInAttempts, runAttempt } from "./sign-in-attempts";

const attempts = () => createSignInAttempts({ epoch: () => 0 });

describe("the wait before a new code", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("counts down from the web's 30 seconds, and tells the screen each second", () => {
    const wait = createResendWait();
    const seen: number[] = [];
    wait.subscribe(() => seen.push(wait.left()));
    expect(wait.left()).toBe(0);
    wait.start();
    expect(wait.left()).toBe(RESEND_SECONDS);
    vi.advanceTimersByTime(3_000);
    expect(seen).toEqual([30, 29, 28, 27]);
    vi.advanceTimersByTime(27_000);
    expect(wait.left()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("goes by the clock: time spent in the mail app counts", () => {
    let now = 1_000;
    const wait = createResendWait(() => now);
    wait.subscribe(() => undefined);
    wait.start();
    now += 25_000; // no tick ran meanwhile: the app was not in front
    vi.advanceTimersByTime(500);
    expect(wait.left()).toBe(5);
  });

  it("is never longer than itself, also when the clock is set back", () => {
    let now = 10_000_000;
    const wait = createResendWait(() => now);
    wait.subscribe(() => undefined);
    wait.start();
    now = 0;
    vi.advanceTimersByTime(500);
    expect(wait.left()).toBe(RESEND_SECONDS);
  });

  it("ends for another address, and leaves no timer when the screen goes", () => {
    const wait = createResendWait();
    const leave = wait.subscribe(() => undefined);
    wait.start();
    wait.clear();
    expect(wait.left()).toBe(0);
    wait.start();
    leave();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("asking for a code (again)", () => {
  it("sends once and starts the wait", async () => {
    const wait = { start: vi.fn() };
    const send = vi.fn(async () => undefined);
    expect(await requestCode(attempts().begin(), wait, send)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(wait.start).toHaveBeenCalledTimes(1);
  });

  it("the server's own limit is shown as it is, and starts the wait", async () => {
    const wait = { start: vi.fn() };
    const failed = vi.fn();
    await runAttempt(
      attempts(),
      async (attempt) => {
        await requestCode(attempt, wait, () => Promise.reject(new SignInError("RATE_LIMITED")));
      },
      { busy: vi.fn(), failed },
    );
    expect(signInMessage(failed.mock.calls[0]![0])).toBe("errors.RATE_LIMITED");
    expect(wait.start).toHaveBeenCalledTimes(1);
  });

  it("any other failure can be tried again at once", async () => {
    const wait = { start: vi.fn() };
    await expect(
      requestCode(attempts().begin(), wait, () => Promise.reject(new SignInError("NETWORK"))),
    ).rejects.toMatchObject({ failure: "NETWORK" });
    expect(wait.start).not.toHaveBeenCalled();
  });

  it("an answer that comes after another address was chosen starts nothing", async () => {
    for (const settle of [
      () => Promise.resolve(),
      () => Promise.reject(new SignInError("RATE_LIMITED")),
    ]) {
      const wait = { start: vi.fn() };
      const all = attempts();
      const asked = requestCode(all.begin(), wait, async () => {
        all.cancel();
        await settle();
      });
      expect(await asked.catch(() => false)).toBe(false);
      expect(wait.start).not.toHaveBeenCalled();
    }
  });
});
