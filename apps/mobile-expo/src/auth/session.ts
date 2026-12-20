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
   * For a sign-out whose session already ended by itself meanwhile (a refused renewal wipes quietly): when that
   * wipe could not remove the session from the Keychain and nobody has signed in since, tries the delete again, and
   * throws WipeIncompleteError when it still cannot. Otherwise does nothing.
   */
  finishWipe(): Promise<void>;
}

export function createSessionManager(options: {
  store: TokenStore;
  /** Exchanges a refresh token for a new pair. Rejects with a RenewalError that says why. */
  refresh: (refreshToken: string) => Promise<TokenSet>;
  /** Runs before the Keychain is first read (the fresh-install wipe). A failure means: do not read. */
  beforeFirstRead?: () => Promise<void>;
  /** Run on every wipe, after the Keychain item is gone: query caches, the Auth client, anything household-scoped. */
  cleaners?: readonly Cleaner[];
  /** Seconds since the epoch. */
  now?: () => number;
}): SessionManager {
  const { store, refresh, beforeFirstRead, cleaners = [] } = options;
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
  const listeners = new Set<() => void>();

  /** The one queue for the Keychain: each access starts when the previous one has finished, whatever its outcome. */
  let keychain: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(access: () => Promise<T>): Promise<T> => {
    const run = keychain.then(access, access);
    keychain = run.catch(() => {});
    return run;
  };
  /** Writes this generation's pair; skipped (false) when the generation ended before the write's turn came. */
  const saveFor = (owner: number, next: TokenSet): Promise<boolean> =>
    inOrder(async () => {
      if (owner !== generation) return false;
      await store.save(next);
      unremoved = false; // the item now holds this session, not the old one
      return true;
    });

  const publish = (next: SessionSnapshot) => {
    if (next.status === snapshot.status && next.userId === snapshot.userId) return;
    snapshot = next;
    for (const listener of [...listeners]) listener();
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
      const failures: unknown[] = [];
      try {
        // Queued after every write asked for before this wipe, so none of them can land after it.
        await inOrder(async () => {
          await store.clear();
          unremoved = false;
        });
      } catch (error) {
        unremoved = true;
        failures.push(error);
      }
      for (const clean of cleaners) {
        try {
          await clean();
        } catch (error) {
          failures.push(error);
        }
      }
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
            await beforeFirstRead?.();
            return store.load();
          });
        } catch {
          stored = null; // unreadable now; nothing is deleted, the next launch tries again
        }
        if (started !== generation) return; // a sign-in or a wipe got there first
        tokens = stored;
        if (stored) issued.add(stored.accessToken);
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
      if (ownWipe) await ownWipe;
      else await wiping?.catch(() => {});
      if (generation !== asked) throw new SignedOutError();
      generation += 1;
      const started = generation;
      await saveFor(started, next);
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

    async finishWipe() {
      const owner = generation;
      await wiping?.catch(() => {});
      if (!unremoved || tokens || owner !== generation) return;
      await inOrder(async () => {
        if (!unremoved || owner !== generation) return; // signed in since: that save replaced the item
        try {
          await store.clear();
          unremoved = false;
        } catch (error) {
          throw new WipeIncompleteError([error]);
        }
      });
    },
  };
}
