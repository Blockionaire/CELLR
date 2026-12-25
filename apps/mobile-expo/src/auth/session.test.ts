import { describe, expect, it, vi, type Mock } from "vitest";
import { ENVIRONMENTS } from "../config/env";
import { deferred, fakeStorage, settle, tokens, type FakeStorage } from "../test/fakes";
import { wipeKeychainOnFreshInstall, type InstallMarker } from "./install-marker";
import {
  createSessionManager,
  RENEW_MARGIN_SECONDS,
  WipeIncompleteError,
  WipeStillRunningError,
} from "./session";
import { createTokenStore } from "./token-store";
import { RenewalError, SessionEndedError, SignedOutError, type TokenSet } from "./tokens";

const KEY = "cellr.session.local";
const BINDING = "local|http://192.168.1.20:3000|http://192.168.1.20:54321";
const NOW = 5_000;

function setup(
  options: {
    storage?: FakeStorage;
    refresh?: Mock<(...args: [string]) => Promise<TokenSet>>;
    cleaners?: (() => void | Promise<void>)[];
    beforeFirstRead?: () => Promise<void>;
    installMarker?: InstallMarker;
    wipeWaitMs?: number;
    readWaitMs?: number;
  } = {},
) {
  const storage = options.storage ?? fakeStorage();
  const store = createTokenStore({
    storage,
    environment: "local",
    environments: ENVIRONMENTS,
    binding: BINDING,
  });
  const refresh =
    options.refresh ?? vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => tokens(2));
  const clock = { now: NOW };
  const session = createSessionManager({
    store,
    refresh,
    now: () => clock.now,
    ...(options.cleaners ? { cleaners: options.cleaners } : {}),
    ...(options.beforeFirstRead ? { beforeFirstRead: options.beforeFirstRead } : {}),
    ...(options.installMarker ? { installMarker: options.installMarker } : {}),
    ...(options.wipeWaitMs ? { wipeWaitMs: options.wipeWaitMs } : {}),
    ...(options.readWaitMs ? { readWaitMs: options.readWaitMs } : {}),
  });
  return { storage, store, refresh, clock, session };
}

/** A refresh call that always fails with `error`, typed as the real one. */
const failing = (error: unknown) =>
  vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => {
    throw error;
  });

/** The session the Keychain holds right now, or null (nothing, or the tombstone of a delete that failed). */
const stored = (storage: FakeStorage): TokenSet | null => {
  const raw = storage.items.get(KEY);
  if (!raw?.startsWith("{")) return null;
  const { binding: _binding, ...rest } = JSON.parse(raw) as TokenSet & { binding: string };
  return rest;
};

/** Signed in with access-1, which expires in ten seconds: any call renews first. */
async function signedInAboutToExpire(options: Parameters<typeof setup>[0] = {}) {
  const ctx = setup(options);
  await ctx.session.adopt(tokens(1, { expiresAt: NOW + 10 }));
  return ctx;
}

describe("restoring the session at launch", () => {
  it("starts as restoring and becomes signed out when the Keychain is empty", async () => {
    const { session } = setup();
    expect(session.getSnapshot()).toEqual({ status: "restoring", userId: null });
    await session.restore();
    expect(session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
  });

  it("picks up the stored session without asking Auth anything", async () => {
    const first = setup();
    await first.session.adopt(tokens(1));

    const { session, refresh } = setup({ storage: first.storage });
    await session.restore();
    expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-a" });
    expect(await session.accessToken()).toBe("access-1");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("runs the fresh-install wipe before the first read", async () => {
    const storage = fakeStorage();
    const beforeFirstRead = vi.fn(async () => {
      expect(storage.calls).toEqual([]);
    });
    const { session } = setup({ storage, beforeFirstRead });
    await session.restore();
    expect(beforeFirstRead).toHaveBeenCalledTimes(1);
    expect(storage.calls).toEqual([`get ${KEY}`]);
  });

  it("reads nothing when that wipe failed", async () => {
    const first = setup();
    await first.session.adopt(tokens(1));
    first.storage.calls.length = 0;

    const { session } = setup({
      storage: first.storage,
      beforeFirstRead: async () => {
        throw new Error("keychain delete failed");
      },
    });
    await session.restore();
    expect(session.getSnapshot().status).toBe("signedOut");
    expect(first.storage.calls).toEqual([]);
  });

  it("is signed out, and deletes nothing, when the Keychain cannot be read", async () => {
    const first = setup();
    await first.session.adopt(tokens(1));
    first.storage.failing.get = true;

    const { session } = setup({ storage: first.storage });
    await session.restore();
    expect(session.getSnapshot().status).toBe("signedOut");
    expect(stored(first.storage)).toEqual(tokens(1));
  });

  describe("when the Keychain neither answers nor fails", () => {
    async function stalled() {
      const first = setup();
      await first.session.adopt(tokens(1));
      const gate = deferred<void>();
      const { storage } = first;
      const getItem = storage.getItem.bind(storage);
      storage.getItem = async (key) => {
        await gate.promise;
        return getItem(key);
      };
      const ctx = setup({ storage, readWaitMs: 20, wipeWaitMs: 20 });
      await ctx.session.restore(); // it ends
      return { ...ctx, storage, gate };
    }

    it("is signed out after a while, deletes nothing, and a late answer opens nobody's cellar", async () => {
      const { session, storage, gate } = await stalled();
      expect(session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
      expect(stored(storage)).toEqual(tokens(1));
      gate.resolve();
      await settle();
      expect(session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
      await expect(session.accessToken()).rejects.toBeInstanceOf(SignedOutError);
    });

    it("lets somebody else sign in once it answers, and never opens the first one's session over theirs", async () => {
      const { session, storage, gate } = await stalled();
      // still stalled: the sign-in gives up within its own deadline, and stores nothing
      await expect(session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
        WipeStillRunningError,
      );
      gate.resolve();
      await settle();
      expect(session.getSnapshot().status).toBe("signedOut");
      await session.adopt(tokens(6, { userId: "user-b" }));
      await settle();
      expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
      expect(stored(storage)?.userId).toBe("user-b");
    });

    it("lets a sign-in that was already waiting go first, not the late answer", async () => {
      const { session, gate } = await stalled();
      const signingIn = session.adopt(tokens(5, { userId: "user-b" }));
      gate.resolve();
      await signingIn;
      await settle();
      expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    });
  });

  it("reads the Keychain once, however often it is asked", async () => {
    const { session, storage } = setup();
    await Promise.all([session.restore(), session.restore()]);
    await session.restore();
    expect(storage.calls).toEqual([`get ${KEY}`]);
  });

  it("does not overwrite a sign-in made while it was still reading, and its fresh-install wipe cannot delete it", async () => {
    const storage = fakeStorage();
    const gate = deferred<void>();
    const { session } = setup({ storage, beforeFirstRead: () => gate.promise });
    const restoring = session.restore();
    // The sign-in's write waits for the fresh-install wipe (one Keychain queue), so that wipe never deletes it.
    const signingIn = session.adopt(tokens(7, { userId: "user-b" }));
    gate.resolve();
    await restoring;
    await signingIn;
    expect(stored(storage)).toEqual(tokens(7, { userId: "user-b" }));
    expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    expect(await session.accessToken()).toBe("access-7");
  });
});

describe("signing in", () => {
  it("writes the session to the Keychain before anyone is told about it", async () => {
    const { session, storage } = setup();
    const seen: (TokenSet | null)[] = [];
    session.subscribe(() => seen.push(stored(storage)));
    await session.adopt(tokens(1));
    expect(seen).toEqual([tokens(1)]);
    expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-a" });
  });

  it("stays signed out when the Keychain refuses the write", async () => {
    const { session, storage } = setup();
    await session.restore();
    storage.failing.set = true;
    await expect(session.adopt(tokens(1))).rejects.toThrow("keychain write failed");
    expect(session.getSnapshot().status).toBe("signedOut");
    await expect(session.accessToken()).rejects.toBeInstanceOf(SignedOutError);
  });

  it("wipes the previous account, cleaners included, before the next one is stored", async () => {
    const order: string[] = [];
    const { session, storage } = setup({
      cleaners: [() => void order.push(`clean (keychain: ${stored(storage)?.userId ?? "empty"})`)],
    });
    await session.adopt(tokens(1));
    await session.adopt(tokens(5, { userId: "user-b" }));
    expect(order).toEqual(["clean (keychain: empty)"]);
    expect(stored(storage)).toEqual(tokens(5, { userId: "user-b" }));
    expect(session.getSnapshot().userId).toBe("user-b");
  });
});

describe("the access token for a call", () => {
  it("is the stored one while it has a minute or more left", async () => {
    const { session, refresh } = setup();
    await session.adopt(tokens(1, { expiresAt: NOW + RENEW_MARGIN_SECONDS }));
    expect(await session.accessToken()).toBe("access-1");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is renewed first when less than a minute is left", async () => {
    const { session, refresh } = setup();
    await session.adopt(tokens(1, { expiresAt: NOW + RENEW_MARGIN_SECONDS - 1 }));
    expect(await session.accessToken()).toBe("access-2");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith("refresh-1");
  });

  it("is refused when nobody is signed in", async () => {
    const { session } = setup();
    await session.restore();
    await expect(session.accessToken()).rejects.toBeInstanceOf(SignedOutError);
    await expect(session.renew()).rejects.toBeInstanceOf(SignedOutError);
  });

  it("falls back to a token that has not expired yet when Auth does not answer", async () => {
    const refresh = failing(new RenewalError("unavailable"));
    const { session } = await signedInAboutToExpire({ refresh });
    expect(await session.accessToken()).toBe("access-1");
  });

  it("does not fall back to a token that has expired", async () => {
    const refresh = failing(new RenewalError("unavailable"));
    const { session, clock } = await signedInAboutToExpire({ refresh });
    clock.now = NOW + 10;
    await expect(session.accessToken()).rejects.toMatchObject({ kind: "unavailable" });
  });
});

describe("renewal is single-flight", () => {
  it("sends one request to Auth for any number of callers at once", async () => {
    const gate = deferred<TokenSet>();
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(() => gate.promise);
    const { session } = await signedInAboutToExpire({ refresh });

    const callers = [
      session.accessToken(),
      session.accessToken(),
      session.renew(),
      session.renew("access-1"),
      session.accessToken(),
    ];
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);

    gate.resolve(tokens(2));
    expect(await Promise.all(callers)).toEqual(Array(5).fill("access-2"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("gives every waiting caller the same failure, from the same single request", async () => {
    const gate = deferred<TokenSet>();
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(() => gate.promise);
    const { session } = await signedInAboutToExpire({ refresh });

    const callers = [session.renew(), session.renew(), session.renew()];
    gate.reject(new RenewalError("unavailable"));
    const results = await Promise.allSettled(callers);
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does not renew again for a 401 on a token the session has already moved on from", async () => {
    const { session, refresh } = await signedInAboutToExpire();
    expect(await session.renew("access-1")).toBe("access-2");
    // four more calls were answered 401 for the old token, but only now get to say so
    expect(await session.renew("access-1")).toBe("access-2");
    expect(await session.renew("access-1")).toBe("access-2");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("starts a new request for the next renewal, with the new refresh token", async () => {
    const refresh = vi
      .fn<(...args: [string]) => Promise<TokenSet>>()
      .mockResolvedValueOnce(tokens(2))
      .mockResolvedValueOnce(tokens(3));
    const { session } = await signedInAboutToExpire({ refresh });
    expect(await session.renew()).toBe("access-2");
    expect(await session.renew("access-2")).toBe("access-3");
    expect(refresh.mock.calls).toEqual([["refresh-1"], ["refresh-2"]]);
  });

  it("can try again after a failed renewal: the failure is not kept", async () => {
    const refresh = vi
      .fn<(...args: [string]) => Promise<TokenSet>>()
      .mockRejectedValueOnce(new RenewalError("unavailable"))
      .mockResolvedValueOnce(tokens(2));
    const { session } = await signedInAboutToExpire({ refresh });
    await expect(session.renew()).rejects.toMatchObject({ kind: "unavailable" });
    expect(await session.renew()).toBe("access-2");
    expect(refresh.mock.calls).toEqual([["refresh-1"], ["refresh-1"]]);
  });
});

describe("what a renewal does with its answer", () => {
  it("writes the new pair to the Keychain before any caller gets it", async () => {
    const { session, storage } = await signedInAboutToExpire();
    const token = await session.accessToken();
    expect(token).toBe("access-2");
    expect(stored(storage)).toEqual(tokens(2));

    // and in that order: the write is the last Keychain call before the token came back
    expect(storage.calls.at(-1)).toBe(`set ${KEY}`);
  });

  it("does not hand out the new token while the Keychain write is still running", async () => {
    const { session, storage } = await signedInAboutToExpire();
    const gate = deferred<void>();
    const setItem = storage.setItem.bind(storage);
    storage.setItem = async (key, value) => {
      await gate.promise;
      await setItem(key, value);
    };

    let handedOut: string | null = null;
    const pending = session.renew().then((t) => (handedOut = t));
    await settle();
    expect(handedOut).toBeNull();
    gate.resolve();
    await pending;
    expect(handedOut).toBe("access-2");
  });

  it("keeps the tokens when Auth does not answer (offline, 5xx, rate limit)", async () => {
    const refresh = failing(new RenewalError("unavailable"));
    const { session, storage } = await signedInAboutToExpire({ refresh });
    await expect(session.renew()).rejects.toMatchObject({ kind: "unavailable" });
    expect(session.getSnapshot().status).toBe("signedIn");
    expect(stored(storage)).toEqual(tokens(1, { expiresAt: NOW + 10 }));
  });

  it("keeps the tokens on an error it does not recognise: signing out is never the guess", async () => {
    const refresh = failing(new TypeError("something else"));
    const { session, storage } = await signedInAboutToExpire({ refresh });
    await expect(session.renew()).rejects.toMatchObject({ kind: "unavailable" });
    expect(stored(storage)).not.toBeNull();
  });

  it("ends the session and wipes everything when Auth refuses", async () => {
    const cleaner = vi.fn();
    const refresh = failing(new RenewalError("refused"));
    const { session, storage } = await signedInAboutToExpire({ refresh, cleaners: [cleaner] });

    await expect(session.accessToken()).rejects.toBeInstanceOf(SessionEndedError);
    expect(session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    expect(stored(storage)).toBeNull();
    expect(cleaner).toHaveBeenCalledTimes(1);
    await expect(session.accessToken()).rejects.toBeInstanceOf(SignedOutError);
  });

  it("fails closed when the new pair cannot be written to the Keychain", async () => {
    const { session, storage } = await signedInAboutToExpire();
    const setItem = storage.setItem.bind(storage);
    storage.setItem = async () => {
      storage.setItem = setItem;
      throw new Error("keychain write failed");
    };
    await expect(session.renew()).rejects.toBeInstanceOf(SessionEndedError);
    expect(session.getSnapshot().status).toBe("signedOut");
    expect(stored(storage)).toBeNull();
  });

  it("ends the session if Auth answers with another person's tokens", async () => {
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () =>
      tokens(2, { userId: "user-b" }),
    );
    const { session, storage } = await signedInAboutToExpire({ refresh });
    await expect(session.renew()).rejects.toBeInstanceOf(SessionEndedError);
    expect(stored(storage)).toBeNull();
  });
});

describe("a wipe", () => {
  it("clears memory at once, then the Keychain, then every cleaner", async () => {
    const order: string[] = [];
    const { session, storage } = setup({
      cleaners: [
        () => void order.push("first"),
        async () => {
          await Promise.resolve();
          order.push("second");
        },
      ],
    });
    await session.adopt(tokens(1));

    const wiping = session.wipe();
    // synchronously: no request started from here on can pick the old token up
    expect(session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    await expect(session.accessToken()).rejects.toBeInstanceOf(SignedOutError);

    await wiping;
    expect(stored(storage)).toBeNull();
    expect(order).toEqual(["first", "second"]);
  });

  it("throws away a renewal that was in flight: its tokens are never stored or used", async () => {
    const gate = deferred<TokenSet>();
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(() => gate.promise);
    const { session, storage } = await signedInAboutToExpire({ refresh });

    const call = session.accessToken();
    await settle();
    await session.wipe();
    gate.resolve(tokens(2));

    await expect(call).rejects.toBeInstanceOf(SignedOutError);
    await settle();
    expect(stored(storage)).toBeNull();
    expect(session.getSnapshot().status).toBe("signedOut");
    await expect(session.accessToken()).rejects.toBeInstanceOf(SignedOutError);
  });

  it("removes a pair whose Keychain write was already under way when the wipe came", async () => {
    const { session, storage } = await signedInAboutToExpire();
    const gate = deferred<void>();
    const setItem = storage.setItem.bind(storage);
    storage.setItem = async (key, value) => {
      await gate.promise; // the wipe's delete overtakes this write
      await setItem(key, value);
    };

    const call = session.renew();
    await settle();
    const wiping = session.wipe(); // its delete waits for the write (one queue)…
    gate.resolve();
    await wiping;

    await expect(call).rejects.toBeInstanceOf(SignedOutError);
    expect(stored(storage)).toBeNull(); // …so the write cannot land after it
  });

  it("does not let an in-flight renewal of the previous account touch the next one", async () => {
    const gate = deferred<TokenSet>();
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(() => gate.promise);
    const { session, storage } = await signedInAboutToExpire({ refresh });

    const old = session.renew();
    await settle();
    await session.wipe();
    await session.adopt(tokens(8, { userId: "user-b" }));
    gate.resolve(tokens(2)); // user-a's renewal answers only now

    await expect(old).rejects.toBeInstanceOf(SignedOutError);
    await settle();
    expect(stored(storage)).toEqual(tokens(8, { userId: "user-b" }));
    expect(await session.accessToken()).toBe("access-8");
  });

  it("an in-flight renewal that fails after the wipe changes nothing either", async () => {
    const gate = deferred<TokenSet>();
    const cleaner = vi.fn();
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(() => gate.promise);
    const { session } = await signedInAboutToExpire({ refresh, cleaners: [cleaner] });

    const old = session.renew();
    await settle();
    await session.wipe();
    await session.adopt(tokens(8, { userId: "user-b" }));
    gate.reject(new RenewalError("refused")); // would end the session, if it were still user-a's

    await expect(old).rejects.toBeInstanceOf(SignedOutError);
    expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    expect(cleaner).toHaveBeenCalledTimes(1); // the wipe's own run, nothing after it
  });

  it("reports a Keychain item it could not delete, and still clears everything else", async () => {
    const cleaner = vi.fn();
    const { session, storage } = setup({ cleaners: [cleaner] });
    await session.adopt(tokens(1));
    storage.failing.delete = true;
    storage.failing.set = true; // no tombstone either

    await expect(session.wipe()).rejects.toBeInstanceOf(WipeIncompleteError);
    expect(session.getSnapshot().status).toBe("signedOut");
    expect(cleaner).toHaveBeenCalledTimes(1);
  });

  it("runs the remaining cleaners when one of them fails", async () => {
    const last = vi.fn();
    const { session, storage } = setup({
      cleaners: [
        () => {
          throw new Error("cache would not clear");
        },
        last,
      ],
    });
    await session.adopt(tokens(1));
    await expect(session.wipe()).rejects.toBeInstanceOf(WipeIncompleteError);
    expect(last).toHaveBeenCalledTimes(1);
    expect(stored(storage)).toBeNull();
  });

  it("is safe to run twice", async () => {
    const cleaner = vi.fn();
    const { session } = setup({ cleaners: [cleaner] });
    await session.adopt(tokens(1));
    await Promise.all([session.wipe(), session.wipe()]);
    expect(session.getSnapshot().status).toBe("signedOut");
    expect(cleaner).toHaveBeenCalledTimes(2);
  });

  it("tells subscribers once per change, and not at all after they unsubscribe", async () => {
    const { session } = setup();
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);
    await session.adopt(tokens(1));
    await session.wipe();
    await session.wipe(); // already signed out: nothing changed
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    await session.adopt(tokens(1));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("one queue for the Keychain: a slow write of an ended session never touches the next one", () => {
  /** Holds the next Keychain write until `release`; later writes go through at once. */
  function holdNextWrite(storage: FakeStorage) {
    const gate = deferred<void>();
    const setItem = storage.setItem.bind(storage);
    let held = true;
    storage.setItem = async (key, value) => {
      if (held) {
        held = false;
        await gate.promise;
      }
      await setItem(key, value);
    };
    return () => gate.resolve();
  }

  it("A's renewal is still writing when A is wiped and B signs in: B stays, in memory and in the Keychain", async () => {
    const { session, storage } = await signedInAboutToExpire();
    const release = holdNextWrite(storage);

    const old = session.renew(); // A's new pair is being written…
    await settle();
    const wiping = session.wipe();
    const signingIn = session.adopt(tokens(8, { userId: "user-b" }));
    await settle();
    release(); // …and lands only now
    await wiping;
    await signingIn;

    await expect(old).rejects.toBeInstanceOf(SignedOutError);
    await settle();
    expect(stored(storage)).toEqual(tokens(8, { userId: "user-b" }));
    expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    expect(await session.accessToken()).toBe("access-8");
  });

  it("A's sign-in is still writing when it is wiped and B signs in: B stays", async () => {
    const { session, storage } = setup();
    await session.restore();
    const release = holdNextWrite(storage);

    const first = session.adopt(tokens(1)); // A's pair is being written…
    first.catch(() => {});
    await settle();
    const wiping = session.wipe();
    const signingIn = session.adopt(tokens(8, { userId: "user-b" }));
    await settle();
    release();
    await wiping;
    await signingIn;

    await expect(first).rejects.toBeInstanceOf(SignedOutError);
    await settle();
    expect(stored(storage)).toEqual(tokens(8, { userId: "user-b" }));
    expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
  });
});

describe("a sign-in and the wipes around it", () => {
  /** Holds the next Keychain delete until `release`. */
  function holdNextDelete(storage: FakeStorage) {
    const gate = deferred<void>();
    const deleteItem = storage.deleteItem.bind(storage);
    let held = true;
    storage.deleteItem = async (key) => {
      if (held) {
        held = false;
        await gate.promise;
      }
      await deleteItem(key);
    };
    return () => gate.resolve();
  }

  it("a wipe asked after a sign-in that was waiting for an earlier wipe cancels it, also after a restart", async () => {
    const { session, storage } = setup();
    await session.adopt(tokens(1));
    const release = holdNextDelete(storage);
    const first = session.wipe(); // A signs out; the delete is slow
    const signingIn = session.adopt(tokens(5)); // a sign-in, waiting for that wipe
    signingIn.catch(() => {});
    const second = session.wipe(); // then another wipe (a session that ended, a second sign-out)
    release();
    await first;
    await second;

    await expect(signingIn).rejects.toBeInstanceOf(SignedOutError);
    expect(session.getSnapshot().status).toBe("signedOut");
    expect(stored(storage)).toBeNull();
    const relaunch = setup({ storage });
    await relaunch.session.restore();
    expect(relaunch.session.getSnapshot().status).toBe("signedOut");
  });

  it("a sign-in that waited for an earlier wipe, with nothing after it, goes through", async () => {
    const { session, storage } = setup();
    await session.adopt(tokens(1));
    const release = holdNextDelete(storage);
    const wiping = session.wipe();
    const signingIn = session.adopt(tokens(5, { userId: "user-b" }));
    release();
    await wiping;
    await signingIn;
    expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    expect(stored(storage)).toEqual(tokens(5, { userId: "user-b" }));
  });

  it("a session the Keychain would not delete is overwritten, so a restart does not bring it back", async () => {
    const { session, storage } = setup();
    await session.adopt(tokens(1));
    storage.failing.delete = true; // the tombstone write still works
    await session.wipe();
    const relaunch = setup({ storage });
    await relaunch.session.restore();
    expect(relaunch.session.getSnapshot().status).toBe("signedOut");
  });

  it("the fresh-install wipe waits its turn in the Keychain queue", async () => {
    const storage = fakeStorage();
    const gate = deferred<void>();
    const setItem = storage.setItem.bind(storage);
    storage.setItem = async (key, value) => {
      await gate.promise;
      await setItem(key, value);
    };
    const beforeFirstRead = vi.fn(async () => {});
    const { session } = setup({ storage, beforeFirstRead });
    const signingIn = session.adopt(tokens(1));
    await settle(); // its write is under way
    const restoring = session.restore();
    await settle();
    expect(beforeFirstRead).not.toHaveBeenCalled();
    gate.resolve();
    await signingIn;
    await restoring;
    expect(beforeFirstRead).toHaveBeenCalledTimes(1);
  });

  it("a sign-in ended while it was finishing the failed fresh-install wipe writes nothing", async () => {
    let freshWipeFails = true;
    const slow = deferred<void>();
    const beforeFirstRead = vi.fn(async () => {
      if (freshWipeFails) throw new Error("keychain delete failed");
      await slow.promise; // the second try is slow
    });
    const { session, storage } = setup({ beforeFirstRead });
    await session.restore(); // that launch's fresh-install wipe fails: a sign-in runs it again first
    freshWipeFails = false;
    storage.calls.length = 0;
    const signingIn = session.adopt(tokens(5, { userId: "user-b" }));
    signingIn.catch(() => {});
    await settle();
    expect(beforeFirstRead).toHaveBeenCalledTimes(2); // under way
    const signOut = session.wipe(); // the sign-in's generation ends while that wipe runs
    slow.resolve();
    await expect(signingIn).rejects.toBeInstanceOf(SignedOutError);
    await signOut;
    expect(storage.calls.filter((call) => call.startsWith("set"))).toEqual([]); // not even for a moment
    expect(stored(storage)).toBeNull();
  });

  it("a sign-in does not wait forever for a cleaner that hangs, and that cleaner never clears a later session", async () => {
    const hung = deferred<void>();
    let hang = true;
    const cleanedFor: (string | null)[] = [];
    const ctx = setup({
      wipeWaitMs: 20,
      cleaners: [
        async () => {
          if (hang) await hung.promise;
          cleanedFor.push(ctx.session.getSnapshot().userId);
        },
      ],
    });
    await ctx.session.adopt(tokens(1));
    const signOut = ctx.session.wipe(); // A signs out; a cleaner does not return
    await expect(ctx.session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
      WipeStillRunningError,
    );
    expect(ctx.session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    expect(stored(ctx.storage)).toBeNull(); // nothing was stored
    // Trying again while it still hangs fails the same way: the late cleaner is still waited for.
    await expect(ctx.session.adopt(tokens(6, { userId: "user-b" }))).rejects.toBeInstanceOf(
      WipeStillRunningError,
    );
    // The cleaner returns at last: it ran over nobody's session, and the next try goes through.
    hang = false;
    hung.resolve();
    await signOut;
    expect(cleanedFor).toEqual([null]);
    await ctx.session.adopt(tokens(7, { userId: "user-b" }));
    expect(ctx.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    expect(stored(ctx.storage)).toEqual(tokens(7, { userId: "user-b" }));
  });

  it("the bound also covers the wipe of the session a sign-in replaces", async () => {
    const hung = deferred<void>();
    const ctx = setup({ wipeWaitMs: 20, cleaners: [() => hung.promise] });
    await ctx.session.adopt(tokens(1));
    // Signed in as A, and B's code is entered: A's wipe is the sign-in's own, and its cleaner hangs.
    await expect(ctx.session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
      WipeStillRunningError,
    );
    expect(ctx.session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    expect(stored(ctx.storage)).toBeNull();
    hung.resolve();
  });
});

describe("a request belongs to the generation it started in", () => {
  it("refuses a 401 for A's token once B has signed in, instead of handing out B's token", async () => {
    const { session, refresh } = setup();
    await session.adopt(tokens(1)); // A: access-1
    await session.wipe();
    await session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));

    await expect(session.renew("access-1")).rejects.toBeInstanceOf(SignedOutError);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("still answers a 401 for an earlier token of the same session with the current one", async () => {
    const { session, refresh } = await signedInAboutToExpire();
    expect(await session.accessToken()).toBe("access-2"); // renewed
    expect(await session.renew("access-1")).toBe("access-2");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("a restored token is the restored session's own", async () => {
    const storage = fakeStorage();
    const first = setup({ storage });
    await first.session.adopt(tokens(1));
    const second = setup({ storage });
    await second.session.restore();
    await second.session.renew("access-1");
    expect(second.refresh).toHaveBeenCalledWith("refresh-1");
  });

  it("goes up on every sign-in and wipe, not on a renewal", async () => {
    const { session } = await signedInAboutToExpire();
    const signedIn = session.epoch();
    await session.accessToken(); // renews
    expect(session.epoch()).toBe(signedIn);
    await session.wipe();
    expect(session.epoch()).toBeGreaterThan(signedIn);
    const afterWipe = session.epoch();
    await session.adopt(tokens(3));
    expect(session.epoch()).toBeGreaterThan(afterWipe);
  });
});

describe("a wipe that could not finish is never silent, also when the session ended by itself", () => {
  /** The install marker in the app's sandbox; the Keychain may refuse, this file does not. */
  const sandboxMarker = () => {
    const marker = {
      present: true,
      /** Make the sandbox refuse to write or delete the marker (a full disk, say). */
      failing: { write: false, remove: false },
      /** Runs once the file is written, before the write's promise settles: something that comes in between. */
      onWrite: null as (() => void) | null,
      async exists() {
        return marker.present;
      },
      async write() {
        if (marker.failing.write) throw new Error("marker write failed");
        marker.present = true;
        marker.onWrite?.();
      },
      async remove() {
        if (marker.failing.remove) throw new Error("marker delete failed");
        marker.present = false;
      },
    };
    return marker;
  };
  /** A launch as runtime.ts wires it: the fresh-install wipe checks the marker before the Keychain is read. */
  function launch(
    storage: FakeStorage,
    marker: InstallMarker,
    cleaners: (() => void | Promise<void>)[] = [],
  ) {
    const keychain = createTokenStore({
      storage,
      environment: "local",
      environments: ENVIRONMENTS,
      binding: BINDING,
    });
    return setup({
      storage,
      installMarker: marker,
      beforeFirstRead: () => wipeKeychainOnFreshInstall(marker, keychain),
      refresh: failing(new RenewalError("refused")),
      cleaners,
    });
  }
  /** Signed in as A with a token about to expire; then the Keychain refuses to delete or overwrite anything. */
  async function endedByItselfButStuck(cleaners: (() => void | Promise<void>)[] = []) {
    const storage = fakeStorage();
    const marker = sandboxMarker();
    const ctx = launch(storage, marker, cleaners);
    await ctx.session.restore();
    await ctx.session.adopt(tokens(1, { expiresAt: NOW + 10 }));
    storage.failing.delete = true;
    storage.failing.set = true;
    const listener = vi.fn();
    ctx.session.subscribe(listener);
    // Not a sign-out: a call that needs a renewal, and Auth refuses it. The wipe is a quiet one.
    await expect(ctx.session.accessToken()).rejects.toBeInstanceOf(SessionEndedError);
    await settle();
    return { ...ctx, storage, marker, listener };
  }

  it("reports it to the signed-out screen, and the next launch deletes the session before reading it", async () => {
    const { session, storage, marker, listener } = await endedByItselfButStuck();
    expect(session.getSnapshot().status).toBe("signedOut");
    expect(session.wipeIncomplete()).toBe(true);
    expect(listener).toHaveBeenCalled();
    expect(stored(storage)?.userId).toBe("user-a"); // still in the Keychain
    expect(marker.present).toBe(false);

    storage.failing.delete = false; // a new launch: the Keychain works again
    storage.failing.set = false;
    const relaunch = launch(storage, marker);
    await relaunch.session.restore();
    expect(relaunch.session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    expect(stored(storage)).toBeNull();
    expect(marker.present).toBe(true);
  });

  it("the next launch reads nothing while the Keychain still refuses the delete", async () => {
    const { storage, marker } = await endedByItselfButStuck();
    const relaunch = launch(storage, marker);
    await relaunch.session.restore();
    expect(relaunch.session.getSnapshot().status).toBe("signedOut");
    expect(marker.present).toBe(false); // so the launch after that deletes first too
  });

  it("try again deletes it, clears the report and gives the marker back", async () => {
    const { session, storage, marker, listener } = await endedByItselfButStuck();
    await expect(session.finishWipe()).rejects.toBeInstanceOf(WipeIncompleteError); // still refused
    expect(session.wipeIncomplete()).toBe(true);
    storage.failing.delete = false;
    listener.mockClear();
    await session.finishWipe();
    expect(session.wipeIncomplete()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(stored(storage)).toBeNull();
    expect(marker.present).toBe(true);
  });

  it("a sign-in after it replaces the item and gives the marker back, so the next launch keeps the new session", async () => {
    const { session, storage, marker } = await endedByItselfButStuck();
    storage.failing.set = false; // the delete is still refused, a write works
    await session.adopt(tokens(5, { userId: "user-b" }));
    expect(marker.present).toBe(true);
    const relaunch = launch(storage, marker);
    await relaunch.session.restore();
    expect(relaunch.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
  });

  it("a sign-in is not reported as kept while the marker that protects it cannot be written back", async () => {
    // (1) A's session ends and the Keychain will not delete it: the marker is taken away.
    const { session, storage, marker } = await endedByItselfButStuck();
    // (2) B signs in in the same launch: the Keychain takes the write, the sandbox refuses the marker.
    storage.failing.set = false;
    marker.failing.write = true;
    await expect(session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
      WipeIncompleteError,
    );
    // Not signed in, and B's pair is not left behind for the next launch to delete (or for anyone to read).
    expect(session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    expect(stored(storage)).toBeNull();
    expect(marker.present).toBe(false);
    expect(session.wipeIncomplete()).toBe(false); // the Keychain holds nothing: nothing to try again
    // (3) Trying again once the sandbox works: the marker comes back with the write, and B survives a restart.
    marker.failing.write = false;
    await session.adopt(tokens(6, { userId: "user-b" }));
    expect(marker.present).toBe(true);
    const relaunch = launch(storage, marker);
    await relaunch.session.restore();
    expect(relaunch.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
  });

  it("puts the marker back before it writes the new session, so B is never written unprotected", async () => {
    const { session, storage, marker } = await endedByItselfButStuck();
    storage.failing.set = false;
    marker.failing.write = true;
    storage.calls.length = 0;
    const written: string[] = [];
    const setItem = storage.setItem.bind(storage);
    storage.setItem = async (key, value) => {
      written.push(value);
      await setItem(key, value);
    };
    await expect(session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
      WipeIncompleteError,
    );
    expect(written.some((value) => value.includes("access-5"))).toBe(false); // not even for a moment
  });

  it("a cleaner that failed in that quiet wipe is reported too, and run again on try again", async () => {
    let fail = true;
    const cleaner = vi.fn(() => {
      if (fail) throw new Error("photo files would not delete");
    });
    const storage = fakeStorage();
    const ctx = launch(storage, sandboxMarker(), [cleaner]);
    await ctx.session.adopt(tokens(1, { expiresAt: NOW + 10 }));
    await expect(ctx.session.accessToken()).rejects.toBeInstanceOf(SessionEndedError);
    await settle();
    expect(ctx.session.wipeIncomplete()).toBe(true);
    fail = false;
    await ctx.session.finishWipe();
    expect(cleaner).toHaveBeenCalledTimes(2);
    expect(ctx.session.wipeIncomplete()).toBe(false);
  });

  it("a new session after a launch whose fresh-install wipe failed survives the launch after that", async () => {
    // (1) A's renewal is refused and the Keychain will not delete or overwrite: the marker is taken away.
    const { storage, marker } = await endedByItselfButStuck();
    // (2) The next launch: the fresh-install wipe fails again, so nothing is read, and the screen says so.
    const second = launch(storage, marker);
    const told = vi.fn();
    second.session.subscribe(told);
    await second.session.restore();
    expect(second.session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    expect(second.session.wipeIncomplete()).toBe(true);
    expect(told).toHaveBeenCalled();
    // (3) The Keychain recovers and B signs in: the wipe is finished first, the marker written, then B is stored.
    storage.failing.delete = false;
    storage.failing.set = false;
    await second.session.adopt(tokens(5, { userId: "user-b" }));
    expect(marker.present).toBe(true);
    expect(second.session.wipeIncomplete()).toBe(false);
    // (4) The launch after that keeps B.
    const third = launch(storage, marker);
    await third.session.restore();
    expect(third.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
  });

  it("a sign-in waits while that failed fresh-install wipe still cannot be done, and stores nothing", async () => {
    const { storage, marker } = await endedByItselfButStuck();
    const second = launch(storage, marker);
    await second.session.restore();
    storage.failing.set = false; // a write would work, the delete still does not
    await expect(second.session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
      WipeIncompleteError,
    );
    expect(second.session.getSnapshot().status).toBe("signedOut");
    expect(stored(storage)?.userId).toBe("user-a"); // B was not written where the next launch would delete it
    expect(marker.present).toBe(false);
  });

  it("try again on that launch finishes the fresh-install wipe", async () => {
    const { storage, marker } = await endedByItselfButStuck();
    const second = launch(storage, marker);
    await second.session.restore();
    storage.failing.delete = false;
    storage.failing.set = false;
    await second.session.finishWipe();
    expect(second.session.wipeIncomplete()).toBe(false);
    expect(stored(storage)).toBeNull();
    expect(marker.present).toBe(true);
  });

  it("finishWipe calls made while one runs share it, and its cleaners never touch the session signed in after", async () => {
    let fail = true;
    const slow = deferred<void>();
    let calls = 0;
    const cleanedFor: (string | null)[] = [];
    const ctx = launch(fakeStorage(), sandboxMarker(), [
      async () => {
        if (fail) throw new Error("photo files would not delete");
        if (++calls === 1) await slow.promise; // the first retry's cleanup is slow
        cleanedFor.push(ctx.session.getSnapshot().userId);
      },
    ]);
    await ctx.session.adopt(tokens(1, { expiresAt: NOW + 10 }));
    await expect(ctx.session.accessToken()).rejects.toBeInstanceOf(SessionEndedError);
    await settle();
    fail = false;
    const tryAgain = ctx.session.finishWipe(); // "Try again"
    const signOut = ctx.session.finishWipe(); // a sign-out of the session that had already ended
    const signingIn = ctx.session.adopt(tokens(5, { userId: "user-b" }));
    await settle();
    slow.resolve();
    await Promise.all([tryAgain, signOut, signingIn]);
    expect(calls).toBe(1);
    expect(cleanedFor).toEqual([null]); // before B, never after
    expect(ctx.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
  });

  it("a sign-in runs the failed cleaners again before it is let in, and none of them after", async () => {
    let fail = true;
    const slow = deferred<void>();
    const cleanedFor: (string | null)[] = [];
    const ctx = launch(fakeStorage(), sandboxMarker(), [
      async () => {
        if (fail) throw new Error("photo files would not delete");
        await slow.promise;
        cleanedFor.push(ctx.session.getSnapshot().userId);
      },
    ]);
    await ctx.session.adopt(tokens(1, { expiresAt: NOW + 10 }));
    await expect(ctx.session.accessToken()).rejects.toBeInstanceOf(SessionEndedError);
    await settle();
    fail = false;
    const signingIn = ctx.session.adopt(tokens(5, { userId: "user-b" })); // nothing to wait for yet
    const tryAgain = ctx.session.finishWipe(); // asked in the same moment
    await settle();
    slow.resolve();
    await Promise.all([signingIn, tryAgain]);
    expect(cleanedFor).toEqual([null]); // once, before B: never over B's session
    expect(ctx.session.getSnapshot().userId).toBe("user-b");
    expect(ctx.session.wipeIncomplete()).toBe(false);
  });

  /** A launch with a renewal that works, as runtime.ts wires it. */
  function launchRenewing(storage: FakeStorage, marker: InstallMarker) {
    const keychain = createTokenStore({
      storage,
      environment: "local",
      environments: ENVIRONMENTS,
      binding: BINDING,
    });
    return setup({
      storage,
      installMarker: marker,
      beforeFirstRead: () => wipeKeychainOnFreshInstall(marker, keychain),
      refresh: vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => tokens(2)),
    });
  }
  /** Holds the next Keychain write until `release`; deletes never run: the app is killed before their turn. */
  function writeThenKilled(storage: FakeStorage) {
    const gate = deferred<void>();
    const setItem = storage.setItem.bind(storage);
    const deleteItem = storage.deleteItem.bind(storage);
    let held = true;
    storage.setItem = async (key, value) => {
      if (held) {
        held = false;
        await gate.promise;
      }
      await setItem(key, value);
    };
    storage.deleteItem = () => new Promise<void>(() => {}); // never runs: the process is gone
    return {
      release: () => gate.resolve(),
      /** The next launch: a new process, with a working Keychain. */
      relaunched: () => {
        storage.setItem = setItem;
        storage.deleteItem = deleteItem;
      },
    };
  }

  describe("which account a restart opens (review of #267)", () => {
    it("1. two sign-ins at once: the one reported as failed is never what a restart opens", async () => {
      const storage = fakeStorage();
      const marker = sandboxMarker();
      const ctx = launch(storage, marker);
      await ctx.session.restore();
      const gate = deferred<void>();
      const setItem = storage.setItem.bind(storage);
      let writes = 0;
      storage.setItem = async (key, value) => {
        writes += 1;
        if (writes === 1) {
          await gate.promise; // the first sign-in's write is slow
          return setItem(key, value);
        }
        throw new Error("keychain write failed"); // and every later write fails, the second sign-in's included
      };
      const a = ctx.session.adopt(tokens(1));
      await settle();
      const b = ctx.session.adopt(tokens(5, { userId: "user-b" })); // B starts while A is writing
      gate.resolve();
      const results = await Promise.allSettled([a, b]);
      storage.setItem = setItem;
      const relaunch = launch(storage, marker);
      await relaunch.session.restore();
      // One at a time: A went through, then B replaced it and failed, so nobody is signed in after a restart.
      expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
      expect(relaunch.session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    });

    it("2. a marker write that fails (iOS did not create the file) means the session is not accepted", async () => {
      // device/install-marker-file.test.ts covers the file itself; here, the write that throws because of it.
      const { session, storage, marker } = await endedByItselfButStuck();
      storage.failing.set = false;
      marker.failing.write = true;
      await expect(session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
        WipeIncompleteError,
      );
      expect(session.getSnapshot().status).toBe("signedOut");
      expect(stored(storage)).toBeNull();
    });

    it("3. a renewal still writing when the session is wiped, and the app killed before the delete: not reopened", async () => {
      const storage = fakeStorage();
      const marker = sandboxMarker();
      const ctx = launchRenewing(storage, marker);
      await ctx.session.restore();
      await ctx.session.adopt(tokens(1, { expiresAt: NOW + 10 }));
      const process = writeThenKilled(storage);
      const renewing = ctx.session.accessToken(); // the renewed pair is being written
      renewing.catch(() => {});
      await settle();
      void ctx.session.wipe(); // a sign-out: signed out at once...
      expect(ctx.session.getSnapshot().status).toBe("signedOut");
      expect(marker.present).toBe(false); // ...and only once the marker is gone
      process.release(); // the write lands; the queued delete never runs
      await settle();
      expect(stored(storage)?.accessToken).toBe("access-2");
      process.relaunched();
      const relaunch = launchRenewing(storage, marker);
      await relaunch.session.restore();
      expect(relaunch.session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
      expect(stored(storage)).toBeNull();
    });

    it("3. the same for a sign-in still writing when a wipe comes", async () => {
      const storage = fakeStorage();
      const marker = sandboxMarker();
      const ctx = launch(storage, marker);
      await ctx.session.restore();
      const process = writeThenKilled(storage);
      const signingIn = ctx.session.adopt(tokens(1));
      signingIn.catch(() => {});
      await settle();
      void ctx.session.wipe();
      expect(marker.present).toBe(false);
      process.release();
      await expect(signingIn).rejects.toBeInstanceOf(SignedOutError);
      expect(stored(storage)?.userId).toBe("user-a"); // written, and the delete never ran
      process.relaunched();
      const relaunch = launch(storage, marker);
      await relaunch.session.restore();
      expect(relaunch.session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
      expect(stored(storage)).toBeNull();
    });

    it("4. a cleaner that failed keeps the next person out, with the report, until it has run", async () => {
      let fail = true;
      const cleaner = vi.fn(() => {
        if (fail) throw new Error("photo files would not delete");
      });
      const ctx = setup({ cleaners: [cleaner] });
      await ctx.session.adopt(tokens(1));
      await expect(ctx.session.wipe()).rejects.toBeInstanceOf(WipeIncompleteError); // A signs out
      expect(ctx.session.wipeIncomplete()).toBe(true);
      await expect(ctx.session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
        WipeIncompleteError,
      );
      expect(ctx.session.getSnapshot().status).toBe("signedOut");
      expect(ctx.session.wipeIncomplete()).toBe(true); // still said, with "Try again"
      expect(stored(ctx.storage)).toBeNull();
      fail = false; // not locked out: once the cleaner works, the sign-in goes through
      await ctx.session.adopt(tokens(6, { userId: "user-b" }));
      expect(cleaner).toHaveBeenCalledTimes(3);
      expect(ctx.session.getSnapshot().userId).toBe("user-b");
      expect(ctx.session.wipeIncomplete()).toBe(false);
    });

    it("5. a subscriber that signs in the moment signed-out is published waits for that wipe", async () => {
      const ctx = setup();
      await ctx.session.adopt(tokens(1));
      let signingIn: Promise<void> | null = null;
      ctx.session.subscribe(() => {
        if (!signingIn && ctx.session.getSnapshot().status === "signedOut")
          signingIn = ctx.session.adopt(tokens(5, { userId: "user-b" }));
      });
      await ctx.session.wipe();
      await signingIn;
      expect(ctx.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
      expect(stored(ctx.storage)).toEqual(tokens(5, { userId: "user-b" }));
    });

    it("6. the repeated fresh-install wipe is under the sign-in's deadline, and a late one stores nothing", async () => {
      let freshWipeFails = true;
      const hung = deferred<void>();
      const beforeFirstRead = vi.fn(async () => {
        if (freshWipeFails) throw new Error("keychain delete failed");
        await hung.promise; // the second try does not return
      });
      const ctx = setup({ beforeFirstRead, wipeWaitMs: 20 });
      await ctx.session.restore();
      freshWipeFails = false;
      await expect(ctx.session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
        WipeStillRunningError,
      );
      hung.resolve(); // it returns at last
      await settle();
      expect(ctx.session.getSnapshot().status).toBe("signedOut");
      expect(stored(ctx.storage)).toBeNull();
      expect(ctx.session.wipeIncomplete()).toBe(false); // that wipe is done now
      await ctx.session.adopt(tokens(6, { userId: "user-b" }));
      expect(ctx.session.getSnapshot().userId).toBe("user-b");
    });

    it("6. a sign-in that gave up while its write was under way is not kept, also after a restart", async () => {
      const storage = fakeStorage();
      const marker = sandboxMarker();
      const ctx = setup({ storage, installMarker: marker, wipeWaitMs: 20 });
      const gate = deferred<void>();
      const setItem = storage.setItem.bind(storage);
      storage.setItem = async (key, value) => {
        await gate.promise; // the Keychain is slow
        await setItem(key, value);
      };
      await expect(ctx.session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
        WipeStillRunningError,
      );
      expect(marker.present).toBe(false); // a restart now deletes whatever the slow write leaves
      gate.resolve();
      await settle();
      expect(ctx.session.getSnapshot().status).toBe("signedOut");
      expect(stored(storage)).toBeNull(); // deleted in turn after the write
    });
  });

  describe("re-review of #267", () => {
    it("R1. a wipe that overlaps the marker write of the wipe before it is not forgotten: B survives a restart", async () => {
      const storage = fakeStorage();
      const marker = sandboxMarker();
      const ctx = launch(storage, marker);
      await ctx.session.restore();
      await ctx.session.adopt(tokens(1));
      let second: Promise<void> | null = null;
      // A signs out; just as that wipe has written the marker back, a second wipe comes and takes it away again.
      marker.onWrite = () => {
        marker.onWrite = null;
        second = ctx.session.wipe();
      };
      await ctx.session.wipe();
      await second;
      expect(marker.present).toBe(true); // the second wipe put it back after its own delete
      await ctx.session.adopt(tokens(5, { userId: "user-b" }));
      const relaunch = launch(storage, marker);
      await relaunch.session.restore();
      expect(relaunch.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    });

    it("R1. the same when the marker write is a failed renewal's clean-up and a sign-out comes in between", async () => {
      const storage = fakeStorage();
      const marker = sandboxMarker();
      const ctx = launchRenewing(storage, marker);
      await ctx.session.restore();
      await ctx.session.adopt(tokens(1, { expiresAt: NOW + 10 }));
      storage.failing.set = true; // the renewed pair cannot be written: its step deletes the item, then the marker...
      let signOut: Promise<void> | null = null;
      marker.onWrite = () => {
        marker.onWrite = null;
        storage.failing.set = false;
        signOut = ctx.session.wipe(); // ...and a sign-out takes it away again before that write has finished
      };
      await expect(ctx.session.accessToken()).rejects.toThrow();
      await signOut;
      await ctx.session.adopt(tokens(5, { userId: "user-b" }));
      expect(marker.present).toBe(true);
      const relaunch = launchRenewing(storage, marker);
      await relaunch.session.restore();
      expect(relaunch.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    });

    it("R2. says a restart is not safe when the marker, the delete and the tombstone all failed", async () => {
      const storage = fakeStorage();
      const marker = sandboxMarker();
      const ctx = launch(storage, marker);
      await ctx.session.restore();
      await ctx.session.adopt(tokens(1));
      storage.failing.delete = true;
      storage.failing.set = true;
      marker.failing.remove = true;
      await expect(ctx.session.wipe()).rejects.toMatchObject({
        name: "WipeIncompleteError",
        restartIsSafe: false,
      });
      await expect(ctx.session.adopt(tokens(5, { userId: "user-b" }))).rejects.toMatchObject({
        name: "WipeIncompleteError",
        restartIsSafe: false,
      });
      // Why: a restart once storage works again would open A.
      storage.failing.delete = false;
      storage.failing.set = false;
      const relaunch = launch(storage, marker);
      await relaunch.session.restore();
      expect(relaunch.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-a" });
    });

    it("R2. says a restart is safe when the marker was taken away, also when the Keychain refused the delete", async () => {
      const storage = fakeStorage();
      const marker = sandboxMarker();
      const ctx = launch(storage, marker);
      await ctx.session.restore();
      await ctx.session.adopt(tokens(1));
      storage.failing.delete = true;
      storage.failing.set = true;
      await expect(ctx.session.wipe()).rejects.toMatchObject({ restartIsSafe: true });
      storage.failing.delete = false;
      storage.failing.set = false;
      const relaunch = launch(storage, marker);
      await relaunch.session.restore();
      expect(relaunch.session.getSnapshot().status).toBe("signedOut"); // as promised
    });

    it("R2. a removal that works again makes a restart safe again", async () => {
      const storage = fakeStorage();
      const marker = sandboxMarker();
      const ctx = launch(storage, marker);
      await ctx.session.restore();
      await ctx.session.adopt(tokens(1));
      storage.failing.delete = true;
      storage.failing.set = true;
      marker.failing.remove = true;
      await expect(ctx.session.wipe()).rejects.toMatchObject({ restartIsSafe: false });
      marker.failing.remove = false;
      await expect(ctx.session.finishWipe()).rejects.toMatchObject({ restartIsSafe: true });
      expect(marker.present).toBe(false);
    });
  });
});
