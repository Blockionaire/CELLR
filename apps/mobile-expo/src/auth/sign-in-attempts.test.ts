import { describe, expect, it, vi } from "vitest";
import { adoptFor, createSignInAttempts } from "./sign-in-attempts";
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
