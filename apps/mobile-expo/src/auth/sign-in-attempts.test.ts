import { describe, expect, it, vi } from "vitest";
import { ENVIRONMENTS } from "../config/env";
import { fakeStorage, type FakeStorage } from "../test/fakes";
import { signInMessage } from "../ui/copy";
import { createSessionManager, WipeStillRunningError } from "./session";
import { adoptFor, createSignInAttempts, runAttempt } from "./sign-in-attempts";
import { createTokenStore } from "./token-store";
import type { TokenSet } from "./tokens";

const tokens = (userId: string): TokenSet => ({
  accessToken: `access-${userId}`,
  refreshToken: `refresh-${userId}`,
  expiresAt: 9_000,
  userId,
});

/** A promise resolved from outside, to let an answer arrive exactly when the test says. */
function later<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const world = () => {
  let epoch = 0;
  const adopt = vi.fn(async () => void (epoch += 1));
  const session = { epoch: () => epoch, adopt };
  return { session, adopt, changeHands: () => void (epoch += 1) };
};

describe("sign-in attempts", () => {
  it("adopts the answer of the current attempt", async () => {
    const { session, adopt } = world();
    const attempt = createSignInAttempts(session).begin();
    expect(await adoptFor(attempt, session, async () => tokens("a"))).toBe(true);
    expect(adopt).toHaveBeenCalledWith(tokens("a"));
  });

  it("never adopts an answer a newer attempt overtook, and aborts its call", async () => {
    const { session, adopt } = world();
    const attempts = createSignInAttempts(session);
    const first = attempts.begin();
    const slow = later<TokenSet>();
    const pending = adoptFor(first, session, () => slow.promise);
    const second = attempts.begin();
    expect(first.signal.aborted).toBe(true);
    expect(first.overtaken()).toBe(true);
    slow.resolve(tokens("a"));
    expect(await pending).toBe(false);
    expect(adopt).not.toHaveBeenCalled();
    expect(second.current()).toBe(true);
  });

  it("never adopts after the screen cancelled (another address, the screen gone)", async () => {
    const { session, adopt } = world();
    const attempts = createSignInAttempts(session);
    const attempt = attempts.begin();
    const slow = later<TokenSet>();
    const pending = adoptFor(attempt, session, () => slow.promise);
    attempts.cancel();
    slow.resolve(tokens("a"));
    expect(await pending).toBe(false);
    expect(adopt).not.toHaveBeenCalled();
    expect(attempt.signal.aborted).toBe(true);
  });

  it("never adopts when the session changed hands while it ran", async () => {
    const { session, adopt, changeHands } = world();
    const attempt = createSignInAttempts(session).begin();
    const slow = later<TokenSet>();
    const pending = adoptFor(attempt, session, () => slow.promise);
    changeHands(); // a wipe, or a sign-in that got there first
    slow.resolve(tokens("a"));
    expect(await pending).toBe(false);
    expect(adopt).not.toHaveBeenCalled();
    expect(attempt.overtaken()).toBe(false); // still this screen's attempt, but its session is not wanted
  });

  it("a failure of an overtaken attempt still reaches the caller, who shows nothing for it", async () => {
    const { session } = world();
    const attempts = createSignInAttempts(session);
    const attempt = attempts.begin();
    const pending = adoptFor(
      attempt,
      session,
      (signal) =>
        new Promise<TokenSet>((_, reject) =>
          signal.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    );
    attempts.begin();
    await expect(pending).rejects.toThrow("aborted");
    expect(attempt.current()).toBe(false);
  });
});

/** The real session manager over a fake Keychain, as the sign-in screen gets it. */
async function realSession(storage: FakeStorage, wipeWaitMs?: number) {
  const store = createTokenStore({
    storage,
    environment: "local",
    environments: ENVIRONMENTS,
    binding: "local|http://192.168.1.20:3000|http://192.168.1.20:54321",
  });
  const session = createSessionManager({
    store,
    refresh: async () => tokens("renewed"),
    now: () => 5_000,
    ...(wipeWaitMs ? { wipeWaitMs } : {}),
  });
  await session.restore();
  return session;
}

/** What the sign-in screen would show: its busy flag, and the sentence of its last failure. */
function screen() {
  const shown = { busy: false, message: null as string | null, failures: [] as unknown[] };
  return {
    shown,
    view: {
      busy: (on: boolean) => void (shown.busy = on),
      failed: (failure: unknown) => {
        shown.failures.push(failure);
        shown.message = signInMessage(failure);
      },
    },
  };
}

describe("the sign-in screen's step (runAttempt): its own adoption's failure is shown, a stale one is not", () => {
  it("shows the failure when the Keychain refuses the write of its own session", async () => {
    const storage = fakeStorage();
    const session = await realSession(storage);
    const attempts = createSignInAttempts(session);
    storage.failing.set = true;
    const { shown, view } = screen();
    await runAttempt(
      attempts,
      async (attempt) => void (await adoptFor(attempt, session, async () => tokens("a"))),
      view,
    );
    // adopt moved the generation before the write failed: the failure is still this attempt's.
    expect(shown.failures).toHaveLength(1);
    expect(shown.message).toBe("errors.INTERNAL");
    expect(shown.busy).toBe(false);
    expect(session.getSnapshot().status).toBe("signedOut");
  });

  it("shows the failure when its own sign-in gives up waiting for the Keychain", async () => {
    const storage = fakeStorage();
    const session = await realSession(storage, 30);
    const attempts = createSignInAttempts(session);
    storage.setItem = () => new Promise<void>(() => {}); // the write never comes back
    const { shown, view } = screen();
    await runAttempt(
      attempts,
      async (attempt) => void (await adoptFor(attempt, session, async () => tokens("a"))),
      view,
    );
    expect(shown.failures).toHaveLength(1);
    expect(shown.failures[0]).toBeInstanceOf(WipeStillRunningError);
    expect(shown.message).toMatch(/^mobile\.security\.wipe\./);
    expect(shown.busy).toBe(false);
    expect(session.getSnapshot().status).toBe("signedOut");
  });

  it("shows nothing for an answer that came after the session changed hands, and adopts nothing", async () => {
    const storage = fakeStorage();
    const session = await realSession(storage);
    const attempts = createSignInAttempts(session);
    const slow = later<TokenSet>();
    const { shown, view } = screen();
    const step = runAttempt(
      attempts,
      async (attempt) => {
        const adopted = await adoptFor(attempt, session, () => slow.promise);
        if (!adopted) throw new Error("stale"); // even a failure of a stale answer says nothing
      },
      view,
    );
    await session.wipe(); // a sign-out got there first
    slow.resolve(tokens("a"));
    await step;
    expect(shown.failures).toEqual([]);
    expect(shown.busy).toBe(false);
    expect(session.getSnapshot().status).toBe("signedOut");
  });

  it("shows nothing for an attempt a newer one overtook, and leaves the newer one's busy state alone", async () => {
    const storage = fakeStorage();
    const session = await realSession(storage);
    const attempts = createSignInAttempts(session);
    const first = screen();
    const second = screen();
    const slow = later<TokenSet>();
    const step = runAttempt(
      attempts,
      async (attempt) => void (await adoptFor(attempt, session, () => slow.promise)),
      first.view,
    );
    const newer = later<void>();
    const next = runAttempt(attempts, () => newer.promise, second.view);
    slow.resolve(tokens("a"));
    await step;
    expect(first.shown.failures).toEqual([]);
    expect(first.shown.busy).toBe(true); // what the screen shows is the newer attempt's now
    expect(session.getSnapshot().status).toBe("signedOut");
    newer.resolve();
    await next;
    expect(second.shown.busy).toBe(false);
  });

  it("a successful own adoption keeps the attempt current", async () => {
    const storage = fakeStorage();
    const session = await realSession(storage);
    const attempt = createSignInAttempts(session).begin();
    expect(await adoptFor(attempt, session, async () => tokens("a"))).toBe(true);
    expect(attempt.current()).toBe(true);
    expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "a" });
  });
});
