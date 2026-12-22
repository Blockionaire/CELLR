import type { InstallMarker } from "./install-marker";
import type { TokenStore } from "./token-store";
import { RenewalError, SessionEndedError, SignedOutError, type TokenSet } from "./tokens";

/**
 * THE ONE OWNER OF THE SESSION ON THIS DEVICE (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.2–§3.5).
 *
 * - The token pair lives in memory here and in the Keychain (through the token store); nowhere else.
 * - Renewal is single-flight: however many callers ask at once, one request goes to Supabase Auth. Refresh tokens
 *   are single-use; presenting one twice outside Auth's short reuse interval ends the whole session.
 * - A renewed pair is written to the Keychain BEFORE anyone gets to use it.
 * - A refused renewal (4xx) means the session is over: everything is wiped. No answer, a 5xx or a rate limit keeps
 *   the tokens, and the caller shows offline.
 * - A wipe is final for whatever was in flight: a renewal that finishes after it is thrown away, never stored.
 * - Every Keychain access of the session manager (the fresh-install wipe included) goes through one queue, in the
 *   order it was asked for, and a write runs only if the
 *   generation that asked for it is still the current one when its turn comes. So a wipe's delete always comes after
 *   any write asked for before it, and a slow write of an ended session can neither overwrite nor delete the next
 *   person's session.
 * - A wipe that could not remove the session from the Keychain (neither the delete nor the tombstone worked) is never
 *   silent, also when the session ended by itself (a refused renewal): `wipeIncomplete()` says so to the signed-out
 *   screen, which offers to try again (`finishWipe`), and the install marker is taken away, so the next launch
 *   deletes every Keychain item before it reads one (install-marker.ts). A cleaner that failed is reported the same
 *   way. The marker comes back once the Keychain holds nothing old: a later delete or a sign-in's write worked. A
 *   sign-in counts as stored only once the marker is back: when it cannot be written, the write is undone and the
 *   sign-in fails (otherwise the next launch would delete that session without a word). A
 *   launch whose fresh-install wipe failed reads nothing and reports it the same way, and runs that wipe again
 *   before any new session is written: otherwise the next launch would delete the new session. Concurrent retries
 *   (`finishWipe`) share one run, and none clears anything once a sign-in is under way.
 * - A sign-in waits for every wipe in progress, but not forever: after `wipeWaitMs` it fails with
 *   WipeStillRunningError and stores nothing, and the wipe that is late can still not clear a later session.
 * - A session's generation (`epoch()`) goes up whenever it changes hands. A request belongs to the generation it
 *   started in: a 401 for a token of an ended generation is never answered with the next person's token, and the API
 *   client neither retries nor resolves a request whose generation has ended (api/client.ts).
 *
 * supabase-js must not renew on its own: two renewers for one refresh token is how a session gets ended by accident.
 * `autoRefreshToken: false` stops only its timer. A client that kept a session would still renew it by itself inside
 * `refreshSession` when it is within 90 seconds of expiry, before renewing the token it was given, so the gateway
 * gives every call a fresh client with no session in it (supabase-gateway.ts). The contract's rules are met here
 * instead: renew before a call when fewer than 60 seconds are left, and once more on a 401 (api/client.ts).
 */

/** Renew before a call when the access token has less than this left (contract §3.4). */
export const RENEW_MARGIN_SECONDS = 60;

export type SessionStatus = "restoring" | "signedOut" | "signedIn";

export interface SessionSnapshot {
  status: SessionStatus;
  userId: string | null;
}

/** Something that holds data of the signed-in person and must forget it when the session ends. */
export type Cleaner = () => void | Promise<void>;

/** The session is gone from memory, but part of the wipe failed (the Keychain item may still exist). */
export class WipeIncompleteError extends Error {
  readonly failures: readonly unknown[];
  constructor(failures: readonly unknown[]) {
    super("The session was not removed completely.");
    this.name = "WipeIncompleteError";
    this.failures = failures;
  }
}

/**
 * A sign-in gave up waiting for the last sign-out to finish clearing this device (a cleaner that does not return).
 * Nothing was stored, and the cleaner can never clear a session that was not let in. Retryable: once that wipe has
 * finished, the next sign-in goes through; restarting the app ends it for certain.
 */
export class WipeStillRunningError extends Error {
  constructor() {
    super("The last sign-out has not finished clearing this device.");
    this.name = "WipeStillRunningError";
  }
}

/** How long a sign-in waits for wipes in progress before it fails with WipeStillRunningError. */
export const WIPE_WAIT_MS = 15_000;

export interface SessionManager {
  getSnapshot(): SessionSnapshot;
  subscribe(listener: () => void): () => void;
  /** Reads the stored session, once per launch. Never throws: a store that cannot be read means signed out. */
  restore(): Promise<void>;
  /** Takes a freshly issued session (after the e-mail code). Any earlier session is wiped first. */
  adopt(tokens: TokenSet): Promise<void>;
  /** A token good for at least a minute, renewing first when needed. */
  accessToken(): Promise<string>;
  /**
   * Renews now. `rejected` is the access token the API just answered 401 to: when the session has already moved on
   * from it (renewed since), the current token is returned and no second renewal is made. A token that was never
   * this generation's (it belonged to someone signed out since) is refused with SignedOutError: it must never be
   * swapped for the next person's.
   */
  renew(rejected?: string): Promise<string>;
  /** The session's generation: goes up on every sign-in and every wipe, never on a renewal. */
  epoch(): number;
  /** Forgets the session everywhere on this device and runs every cleaner. Safe to call twice. */
  wipe(): Promise<void>;
  /**
   * Signed out, but the last wipe did not finish: the session may still be in the Keychain, a cleaner failed, or
   * this launch's fresh-install wipe failed (nothing was read, and a sign-in waits until it has been done).
   * Subscribers are told when this changes. A wipe that ended a session by itself reports here, not to a caller.
   */
  wipeIncomplete(): boolean;
  /**
   * Finishes a wipe that did not finish (`wipeIncomplete`), while nobody has signed in since: runs this launch's
   * failed fresh-install wipe again, deletes the Keychain item again and runs the cleaners again, and throws
   * WipeIncompleteError when that still fails. Otherwise does nothing. Calls made while one runs share it. For the
   * signed-out screen's "try again", and for a sign-out whose session already ended by itself.
   */
  finishWipe(): Promise<void>;
}

export function createSessionManager(options: {
  store: TokenStore;
  /** Exchanges a refresh token for a new pair. Rejects with a RenewalError that says why. */
  refresh: (refreshToken: string) => Promise<TokenSet>;
  /** Runs before the Keychain is first read (the fresh-install wipe). A failure means: do not read. */
  beforeFirstRead?: () => Promise<void>;
  /**
   * The install marker that `beforeFirstRead` checks. Taken away when a wipe cannot remove the session from the
   * Keychain, so that the next launch deletes it before reading; written again once the Keychain holds nothing old.
   */
  installMarker?: Pick<InstallMarker, "remove" | "write">;
  /** Run on every wipe, after the Keychain item is gone: query caches, the Auth client, anything household-scoped. */
  cleaners?: readonly Cleaner[];
  /** Seconds since the epoch. */
  now?: () => number;
  /** How long a sign-in waits for wipes in progress (default WIPE_WAIT_MS). */
  wipeWaitMs?: number;
}): SessionManager {
  const {
    store,
    refresh,
    beforeFirstRead,
    installMarker,
    cleaners = [],
    wipeWaitMs = WIPE_WAIT_MS,
  } = options;
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));

  let tokens: TokenSet | null = null;
  let snapshot: SessionSnapshot = { status: "restoring", userId: null };
  /** Goes up whenever the session changes hands (adopt, wipe). Work started under an older number is discarded. */
  let generation = 0;
  /** The access tokens this generation has held (the first one and every renewal). Emptied when it ends. */
  let issued = new Set<string>();
  let inflight: Promise<string> | null = null;
  let restoring: Promise<void> | null = null;
  let wiping: Promise<void> | null = null;
  /** The last wipe could not remove the session from the Keychain (it may still be there). */
  let unremoved = false;
  /** A cleaner of the last wipe failed. */
  let uncleaned = false;
  /** The install marker was taken away because of `unremoved` and is not back yet. */
  let markerTaken = false;
  /**
   * This launch's fresh-install wipe failed (or the marker was missing and could not be settled): the Keychain was
   * not read, may still hold an ended session, and the marker is still missing. Settled (every item deleted, the
   * marker written) before any new session is written, or the next launch's wipe would delete that one.
   */
  let freshWipePending = false;
  /** The generation that holds a session, or is writing one (a sign-in under way): no wipe is finished for it. */
  let holder: number | null = null;
  /** The `finishWipe` in flight, and the generation it was started for: concurrent calls share it. */
  let finishing: { owner: number; run: Promise<void> } | null = null;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  const isIncomplete = () => tokens === null && (unremoved || uncleaned || freshWipePending);
  /** Runs `change`, and tells subscribers if `wipeIncomplete()` changed with it. */
  const reporting = <T>(change: () => T): T => {
    const before = isIncomplete();
    const result = change();
    if (isIncomplete() !== before) tell();
    return result;
  };

  /** The one queue for the Keychain: each access starts when the previous one has finished, whatever its outcome. */
  let keychain: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(access: () => Promise<T>): Promise<T> => {
    const run = keychain.then(access, access);
    keychain = run.catch(() => {});
    return run;
  };
  /**
   * The Keychain holds nothing old any more: the next launch may read it again without deleting first. Answers the
   * failure when the marker could not be written (it is then still missing, and `markerTaken` stays set).
   */
  const giveMarkerBack = async (): Promise<unknown[]> => {
    if (!markerTaken || !installMarker) return [];
    try {
      await installMarker.write();
      markerTaken = false;
      return [];
    } catch (error) {
      return [error];
    }
  };
  /** Inside the queue: deletes the session item; when that fails, the next launch is made to delete it first. */
  const clearOrDoubt = async (): Promise<unknown[]> => {
    try {
      await store.clear();
      reporting(() => (unremoved = false));
      // A marker that will not come back is harmless here: the Keychain is empty, so the next launch's delete removes
      // nothing. The next sign-in writes it again before its session counts as kept (`saveFor`).
      await giveMarkerBack();
      return [];
    } catch (error) {
      reporting(() => (unremoved = true));
      if (!installMarker) return [error];
      try {
        await installMarker.remove();
        markerTaken = true;
        return [error];
      } catch (markerError) {
        return [error, markerError];
      }
    }
  };
  /** Inside the queue: runs the fresh-install wipe again when this launch's failed; answers its failure. */
  const settleFreshWipe = async (): Promise<unknown[]> => {
    if (!freshWipePending) return [];
    try {
      await beforeFirstRead?.();
      reporting(() => (freshWipePending = false));
      return [];
    } catch (error) {
      return [error];
    }
  };
  /**
   * Runs every cleaner, also when one fails; answers the failures. With `owner`, a cleaner is not started once that
   * generation has ended: it would clear the next session's data.
   */
  const runCleaners = async (owner?: number): Promise<unknown[]> => {
    const failures: unknown[] = [];
    for (const clean of cleaners) {
      if (owner !== undefined && owner !== generation) break;
      try {
        await clean();
      } catch (error) {
        failures.push(error);
      }
    }
    return failures;
  };
  /**
   * Writes this generation's pair; skipped (false) when the generation ended before the write's turn came, also
   * while the fresh-install wipe was being finished. A pair counts as kept only with the install marker in place: a
   * missing marker makes the next launch delete it. So when the marker was taken away (a wipe could not delete the
   * old session) and cannot be written back, the write is undone and the save fails: the person sees the sign-in
   * fail now and can try again, instead of being signed out by the next launch.
   */
  const saveFor = (owner: number, next: TokenSet): Promise<boolean> =>
    inOrder(async () => {
      if (owner !== generation) return false;
      // Never a session the next launch's fresh-install wipe would delete: that wipe is finished first.
      const unsettled = await settleFreshWipe();
      if (unsettled.length > 0) throw new WipeIncompleteError(unsettled);
      if (owner !== generation) return false; // ended while that wipe ran: this pair is nobody's now
      await store.save(next);
      reporting(() => (unremoved = false)); // the item now holds this session, not the old one
      const unprotected = await giveMarkerBack();
      if (unprotected.length === 0) return true;
      // Still inside the queue: nothing asked after this write has run yet, so this delete can only hit this pair.
      try {
        await store.clear();
      } catch (error) {
        // A pair nobody holds is left behind; the missing marker has the next launch delete it, and the signed-out
        // screen offers to try again now.
        reporting(() => (unremoved = true));
        unprotected.push(error);
      }
      throw new WipeIncompleteError(unprotected);
    });

  const publish = (next: SessionSnapshot) => {
    if (next.status === snapshot.status && next.userId === snapshot.userId) return;
    snapshot = next;
    tell();
  };

  const wipe = (): Promise<void> => {
    // Memory first, synchronously: from here on no request can pick up the old token.
    generation += 1;
    tokens = null;
    issued = new Set();
    inflight = null;
    publish({ status: "signedOut", userId: null });

    const previous = wiping;
    const run = (async () => {
      await previous?.catch(() => {});
      // Queued after every write asked for before this wipe, so none of them can land after it.
      const failures = await inOrder(clearOrDoubt);
      const cleaning = await runCleaners();
      reporting(() => (uncleaned = cleaning.length > 0));
      failures.push(...cleaning);
      if (failures.length > 0) throw new WipeIncompleteError(failures);
    })();
    const tracked = run.finally(() => {
      if (wiping === tracked) wiping = null;
    });
    // A caller that does not await still must not cause an unhandled rejection.
    tracked.catch(() => {});
    wiping = tracked;
    return tracked;
  };

  /**
   * A sign-in's wait for the wipes in progress: its own first (whose failure is the sign-in's), then every other one,
   * those begun meanwhile included, all within one `wipeWaitMs`. Past that it throws WipeStillRunningError and the
   * sign-in stores nothing. The wipe that is late keeps running; since `wiping` is cleared only when the last wipe
   * has finished, every later sign-in waits for it too, so its cleaners can never clear a session let in after them.
   */
  const waitForWipes = async (own: Promise<void> | null): Promise<void> => {
    if (!own && !wiping) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), wipeWaitMs);
    });
    const done = () => "done" as const;
    try {
      if (own && (await Promise.race([own.then(done), late])) === "late")
        throw new WipeStillRunningError();
      for (let pending = wiping; pending; pending = wiping)
        if ((await Promise.race([pending.then(done, done), late])) === "late")
          throw new WipeStillRunningError();
    } finally {
      clearTimeout(timer);
    }
  };

  /** For the paths where the session ended by itself: the caller hears SessionEndedError, not the wipe's details. */
  const wipeQuietly = () => wipe().catch(() => {});

  const renew = (rejected?: string): Promise<string> => {
    const current = tokens;
    if (!current) return Promise.reject(new SignedOutError());
    // Refused for a token of an earlier generation: that request was someone else's, signed out since.
    if (rejected !== undefined && !issued.has(rejected))
      return Promise.reject(new SignedOutError());
    if (rejected !== undefined && current.accessToken !== rejected)
      return Promise.resolve(current.accessToken);
    if (inflight) return inflight;

    const started = generation;
    const run = (async (): Promise<string> => {
      let next: TokenSet;
      try {
        next = await refresh(current.refreshToken);
      } catch (error) {
        if (started !== generation) throw new SignedOutError();
        if (error instanceof RenewalError && error.kind === "refused") {
          await wipeQuietly();
          throw new SessionEndedError();
        }
        // Anything else is "no answer": the tokens stay, and a later call tries again.
        throw error instanceof RenewalError ? error : new RenewalError("unavailable");
      }
      // Signed out (or signed in as someone else) while Auth was answering: this pair is nobody's now.
      if (started !== generation) throw new SignedOutError();
      if (next.userId !== current.userId) {
        await wipeQuietly();
        throw new SessionEndedError();
      }
      try {
        await saveFor(started, next); // the Keychain first, then use
      } catch {
        // The old refresh token is spent and the new pair cannot be kept: fail closed rather than run on a session
        // that would not survive a restart.
        if (started === generation) await wipeQuietly();
        throw new SessionEndedError();
      }
      // Ended while the Keychain was being written: the wipe that ended it deletes after this write (one queue), so
      // nothing is cleared here, which could be the next person's session by now.
      if (started !== generation) throw new SignedOutError();
      tokens = next;
      issued.add(next.accessToken);
      return next.accessToken;
    })();
    const tracked = run.finally(() => {
      if (inflight === tracked) inflight = null;
    });
    inflight = tracked;
    return tracked;
  };

  return {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    restore() {
      restoring ??= (async () => {
        const started = generation;
        let stored: TokenSet | null = null;
        try {
          // The fresh-install wipe goes through the same queue as every other Keychain access.
          stored = await inOrder(async () => {
            try {
              await beforeFirstRead?.();
            } catch (error) {
              reporting(() => (freshWipePending = true)); // the signed-out screen says so, and offers to try again
              throw error;
            }
            return store.load();
          });
        } catch {
          stored = null; // unreadable now; nothing is deleted, the next launch tries again
        }
        if (started !== generation) return; // a sign-in or a wipe got there first
        tokens = stored;
        if (stored) {
          issued.add(stored.accessToken);
          holder = generation;
        }
        publish(
          stored
            ? { status: "signedIn", userId: stored.userId }
            : { status: "signedOut", userId: null },
        );
      })();
      return restoring;
    },

    async adopt(next) {
      // The sign-in belongs to the moment it was asked: a wipe asked after that (a sign-out, a session that ended)
      // wins, also when it was queued behind an earlier wipe this sign-in was still waiting for.
      const ownWipe = tokens ? wipe() : null; // bumps the generation at once
      const asked = generation;
      // Every wipe in progress finishes first, a `finishWipe` begun while this one waited included: none of their
      // cleaners may run once this session is in. A wipe that hangs fails the sign-in instead of blocking it forever.
      await waitForWipes(ownWipe);
      if (generation !== asked) throw new SignedOutError();
      generation += 1;
      const started = generation;
      holder = started;
      try {
        await saveFor(started, next);
      } catch (error) {
        if (holder === started) holder = null; // nothing was stored: this generation is a signed-out one
        throw error;
      }
      // A wipe came during the write: it deletes after it (one queue); nothing to clear here.
      if (started !== generation) throw new SignedOutError();
      tokens = next;
      issued = new Set([next.accessToken]);
      publish({ status: "signedIn", userId: next.userId });
    },

    async accessToken() {
      const current = tokens;
      if (!current) throw new SignedOutError();
      if (current.expiresAt - now() >= RENEW_MARGIN_SECONDS) return current.accessToken;
      try {
        return await renew();
      } catch (error) {
        // Auth did not answer, but the token in hand has not expired yet: the API may still take it.
        if (
          error instanceof RenewalError &&
          error.kind === "unavailable" &&
          tokens === current &&
          current.expiresAt > now()
        )
          return current.accessToken;
        throw error;
      }
    },

    renew,
    epoch: () => generation,
    wipe,
    wipeIncomplete: isIncomplete,

    finishWipe() {
      const owner = generation;
      if (holder === owner) return Promise.resolve(); // signed in, or a sign-in is being written: nothing old to finish
      // Asked again while one runs (the session ended by itself, a sign-out, "Try again"): the same one.
      if (finishing && finishing.owner === owner) return finishing.run;
      const previous = wiping;
      // Tracked as a wipe, so a sign-in asked meanwhile waits for it and its cleaners never touch the next session.
      const run = (async () => {
        await previous?.catch(() => {});
        if (!isIncomplete() || owner !== generation || holder === owner) return;
        const failures = await inOrder(async () => {
          if (owner !== generation) return []; // signed in since: that write settled the Keychain
          const found = await settleFreshWipe();
          if (unremoved) found.push(...(await clearOrDoubt()));
          return found;
        });
        if (uncleaned && owner === generation) {
          const cleaning = await runCleaners(owner);
          if (owner === generation) reporting(() => (uncleaned = cleaning.length > 0));
          failures.push(...cleaning);
        }
        if (failures.length > 0) throw new WipeIncompleteError(failures);
      })();
      const tracked = run.finally(() => {
        if (wiping === tracked) wiping = null;
        if (finishing?.run === tracked) finishing = null;
      });
      tracked.catch(() => {});
      wiping = tracked;
      finishing = { owner, run: tracked };
      return tracked;
    },
  };
}
