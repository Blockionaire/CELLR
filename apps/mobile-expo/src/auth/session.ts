import { createCleanupRecord, type CleanedMarker } from "./cleanup-record";
import type { InstallMarker } from "./install-marker";
import type { TokenStore } from "./token-store";
import { RenewalError, SessionEndedError, SignedOutError, type TokenSet } from "./tokens";

/**
 * THE ONE OWNER OF THE SESSION ON THIS DEVICE (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.2–§3.5).
 *
 * Tokens and renewal:
 * - The token pair lives in memory here and in the Keychain (through the token store); nowhere else.
 * - Renewal is single-flight: however many callers ask at once, one request goes to Supabase Auth. Refresh tokens
 *   are single-use; presenting one twice outside Auth's short reuse interval ends the whole session.
 * - A renewed pair is written to the Keychain BEFORE anyone gets to use it.
 * - A refused renewal (4xx) means the session is over: everything is wiped. No answer, a 5xx or a rate limit keeps
 *   the tokens, and the caller shows offline.
 * - A session's generation (`epoch()`) goes up whenever it changes hands (a wipe, a sign-in). A request belongs to
 *   the generation it started in: a 401 for a token of an ended generation is never answered with the next person's
 *   token, and the API client neither retries nor resolves a request whose generation has ended (api/client.ts).
 *
 * The Keychain, and which session a restart opens. These rules decide which account the phone opens:
 * 1. ONE QUEUE. Every Keychain access (the fresh-install wipe included) runs in one queue, one at a time, in the
 *    order asked. So while a step of the queue runs, no other Keychain write is in flight.
 * 2. A WRITE IS COMMITTED INSIDE ITS STEP. A step writes only for the current generation, checks again after the
 *    write, and only then hands the pair out (memory, `signedIn`), synchronously. A generation that ended during the
 *    write never gets its pair, and the wipe that ended it deletes it in a later step.
 * 3. THE MARKER GOES FIRST. Every wipe takes the install marker away synchronously, before it tells anyone that the
 *    session is over (the file delete in device/install-marker-file.ts is synchronous); a sign-out does so already
 *    when it starts, before it asks the server (`markEnding`, auth/sign-out.ts). If the app is killed before
 *    the queued delete has run, the next launch finds no marker and deletes every Keychain item before it reads one
 *    (install-marker.ts). The marker is written back only inside a step, and only while the Keychain holds nothing
 *    old: after a delete (or a tombstone) worked, after the fresh-install wipe, by a sign-in before it writes, or for
 *    an ending that was called off (`callOffEnding`: the same session still in, no wipe since, and no other ending of
 *    this generation outstanding, before it or after it). A sign-out's ending is never called off, so once a sign-out
 *    has begun, nothing puts the marker back before its wipe: within its generation it cannot be undone.
 *    By rule 1 nothing can be in flight then, so a wipe that comes during that step has nothing new to protect.
 *    Every removal and write goes through `takeMarkerAway` and `markerWritten`: a write counts (`markerAway`
 *    false) only if no removal came while it ran, so a wipe that overlaps a marker write is never forgotten.
 * 4. NO SIGN-IN OVER A DEBT. A sign-in is admitted only when the last wipe is finished: the Keychain item deleted,
 *    every cleaner run, this launch's fresh-install wipe done (`finishWipe`, run again for it), and the marker back
 *    (written and checked, before its own write). Otherwise it fails with WipeIncompleteError, and it has written
 *    nothing: the signed-out screen says so (`wipeIncomplete()`) and offers to try again.
 * 5. ONE SIGN-IN AT A TIME, WITHIN ONE DEADLINE. Sign-ins run one after the other. Each waits for the sign-in and the
 *    wipes before it, and for its debt to be settled, for at most `wipeWaitMs` all together; then it fails with
 *    WipeStillRunningError. Work that is late keeps running as a wipe (`wiping`), which every later sign-in waits for,
 *    so no late cleaner clears a session let in after it; a sign-in that gave up after its write was queued is ended
 *    like a session (rule 3), so that write is never kept.
 * 6. A WIPE IS NEVER SILENT. When the Keychain item could not be removed (neither the delete nor the tombstone
 *    worked), a cleaner failed, or this launch's fresh-install wipe failed, `wipeIncomplete()` says so, also when the
 *    session ended by itself. Concurrent retries (`finishWipe`) share one run.
 * 7. NO RESTART ADVICE THAT COULD OPEN THE LAST ACCOUNT. When the marker could not be taken away and the Keychain may
 *    still hold the ended session, a restart could open it again: the errors say so (`restartIsSafe` false), and the
 *    sign-in screen tells the person to keep trying instead (ui/copy.ts). In every other case a restart is safe: the
 *    next launch deletes before it reads, or the Keychain holds nothing old. A cleaner that failed while its debt
 *    could not be recorded (rule 8) is such a case too: a restart would forget it.
 * 8. A FAILED CLEANER OUTLIVES A RESTART. Every wipe records, synchronously and before it starts (a sign-out already
 *    in `markEnding`), that its cleaners are owed: the "cleaned" marker is taken away (auth/cleanup-record.ts). It is
 *    written back only once every cleaner has run. At launch, before the Keychain is read and before any sign-in, a
 *    missing marker (a kill halfway, a cleaner that failed, a fresh install, an upgrade, a marker that cannot be
 *    read) runs every cleaner again; while one still fails, no stored session is restored and rule 4 keeps the next
 *    person out, with the report and "Try again". A launch waits for that at most `wipeWaitMs`; work that is late
 *    goes on as a wipe that every sign-in waits for (rule 5).
 * 9. A LAUNCH ENDS. A Keychain that neither answers nor fails counts, after `readWaitMs`, as one that cannot be read:
 *    signed out, and nothing is deleted. What it answers later opens nothing: somebody else may be signing in by then.
 *    That sign-in waits behind the late read (rule 1), within its own deadline (rule 5).
 *
 * What these rules do not cover: a marker delete that fails and the app killed before the queued Keychain delete (a
 * restart then opens the ended session; while the app runs, rule 7 applies); a power loss in the moment after a
 * marker delete, before iOS has made it durable; and a file that a cleaner finds only through the memory of the
 * launch that wrote it (a photo the registry knew of outside the camera modules' folders) is not found by the run
 * after a restart.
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

/**
 * The session is gone from memory, but part of the wipe failed (the Keychain item may still exist).
 * `restartIsSafe` is false when a restart could open the ended session again: the install marker could not be
 * taken away and the Keychain may still hold that session (rule 7).
 */
export class WipeIncompleteError extends Error {
  readonly failures: readonly unknown[];
  readonly restartIsSafe: boolean;
  constructor(failures: readonly unknown[], restartIsSafe = true) {
    super("The session was not removed completely.");
    this.name = "WipeIncompleteError";
    this.failures = failures;
    this.restartIsSafe = restartIsSafe;
  }
}

/**
 * A sign-in gave up waiting for the last sign-out to finish clearing this device (a cleaner, or the Keychain, that
 * does not return). Nothing was stored, and the late work can never clear a session that was not let in. Retryable:
 * once that work has finished, the next sign-in goes through. `restartIsSafe` as for WipeIncompleteError.
 */
export class WipeStillRunningError extends Error {
  readonly restartIsSafe: boolean;
  constructor(restartIsSafe = true) {
    super("The last sign-out has not finished clearing this device.");
    this.name = "WipeStillRunningError";
    this.restartIsSafe = restartIsSafe;
  }
}

/** How long a sign-in waits, all together, before it fails with WipeStillRunningError. */
export const WIPE_WAIT_MS = 15_000;
/** How long a launch waits for the Keychain (rule 9). It answers in milliseconds. */
export const READ_WAIT_MS = 10_000;

export interface SessionManager {
  getSnapshot(): SessionSnapshot;
  subscribe(listener: () => void): () => void;
  /** Reads the stored session, once per launch. Never throws: a store that cannot be read means signed out. */
  restore(): Promise<void>;
  /**
   * Takes a freshly issued session (after the e-mail code). Any earlier session is wiped first, and the last wipe is
   * finished first (WipeIncompleteError when it cannot be; WipeStillRunningError when it takes too long).
   */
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
  /**
   * Whose session `accessToken` is: the user id of this generation when the token is one it was issued (one person per
   * generation: a renewal for someone else ends the session), else null. The API client sends it as the person header.
   */
  person(accessToken: string): string | null;
  /** The session's generation: goes up on every sign-in and every wipe, never on a renewal. */
  epoch(): number;
  /** Forgets the session everywhere on this device and runs every cleaner. Safe to call twice. */
  wipe(): Promise<void>;
  /**
   * A sign-out has begun: takes the install marker away now (synchronously), while the session stays in memory for
   * ending it on the server. If the app is killed before the wipe, the next launch deletes the session before it
   * reads it. The wipe that follows writes the marker back once the Keychain holds nothing old. Answers the ending's
   * number, for `callOffEnding`; null when nobody is signed in.
   */
  markEnding(): number | null;
  /**
   * The ending `markEnding` answered `ending` for is called off, certainly (an account deletion the server refused,
   * with a reason): the install marker and the "cleaned" marker are written back in a step of the queue, so the next
   * launch opens this session again. Only while it is the same session, still signed in, no wipe came since, and no
   * other ending of this generation is outstanding (a sign-out begun before it or after it: never called off, it
   * stands until its wipe); otherwise nothing happens. Never throws: a marker that stays away only means the next
   * launch is signed out.
   */
  callOffEnding(ending: number | null): Promise<void>;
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
   * signed-out screen's "try again", for a sign-out whose session already ended by itself, and for a sign-in.
   */
  finishWipe(): Promise<void>;
}

export function createSessionManager(options: {
  store: TokenStore;
  /** Exchanges a refresh token for a new pair. Rejects with a RenewalError that says why. */
  refresh: (refreshToken: string) => Promise<TokenSet>;
  /** Runs before the Keychain is first read (the fresh-install wipe). A failure means: do not read. */
  beforeFirstRead?: () => Promise<void>;
  /** The install marker that `beforeFirstRead` checks: taken away by every wipe, written back once it is safe. */
  installMarker?: Pick<InstallMarker, "remove" | "write">;
  /** The "cleaned" marker (rule 8). Without it, a failed cleaner is remembered for this launch only. */
  cleanedMarker?: CleanedMarker;
  /** Run on every wipe, after the Keychain item is gone: query caches, the Auth client, anything household-scoped. */
  cleaners?: readonly Cleaner[];
  /** Seconds since the epoch. */
  now?: () => number;
  /** How long a sign-in waits, all together (default WIPE_WAIT_MS). */
  wipeWaitMs?: number;
  /** How long a launch waits for the Keychain (default READ_WAIT_MS). */
  readWaitMs?: number;
}): SessionManager {
  const {
    store,
    refresh,
    beforeFirstRead,
    installMarker,
    cleanedMarker,
    cleaners = [],
    wipeWaitMs = WIPE_WAIT_MS,
    readWaitMs = READ_WAIT_MS,
  } = options;
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));

  let tokens: TokenSet | null = null;
  let snapshot: SessionSnapshot = { status: "restoring", userId: null };
  /** Goes up whenever the session changes hands (a sign-in, a wipe). Work started under an older number is dropped. */
  let generation = 0;
  /** Every `wipe()` asked for: a sign-in asked before one of them loses to it. */
  let wipesAsked = 0;
  /** The access tokens this generation has held (the first one and every renewal). Emptied when it ends. */
  let issued = new Set<string>();
  let inflight: Promise<string> | null = null;
  let restoring: Promise<void> | null = null;
  /** The last wipe or `finishWipe` in progress; each one waits for the one before. */
  let wiping: Promise<void> | null = null;
  /** The last sign-in in progress; each one waits for the one before. */
  let signingIn: Promise<void> | null = null;
  /** The `finishWipe` in flight, and the generation it was started for: concurrent calls share it. */
  let finishing: { owner: number; run: Promise<void> } | null = null;
  /** The generation that holds a session, or is writing one (a sign-in under way): no wipe is finished for it. */
  let holder: number | null = null;

  // What the last wipe left undone. Each is settled before a sign-in is let in (rule 4).
  /** The Keychain item could not be removed (it may still hold an ended session). */
  let unremoved = false;
  /** A cleaner of the last wipe failed. */
  let uncleaned = false;
  /** This launch's fresh-install wipe failed: nothing was read, the Keychain may hold anything, the marker is gone. */
  let freshWipePending = false;
  /** The install marker may be missing (a wipe took it away) and has not been written back since. */
  let markerAway = false;
  /** Every removal of the marker so far: a marker write counts only if none came while it ran. */
  let removals = 0;
  /**
   * The last removal of the marker failed and the Keychain may still hold an ended session: a restart could open it
   * again (rule 7). Cleared once a removal works or the Keychain holds nothing old.
   */
  let markerStuck = false;
  /** Rule 8: the cleaner debt on disk. */
  const record = createCleanupRecord(cleanedMarker);
  /**
   * Every `markEnding` not called off, by its number: its generation, marker removal and debt. A sign-out's stays
   * until its generation ends, and keeps every other ending of that generation from being called off (rule 3).
   */
  let endings = 0;
  const outstanding = new Map<
    number,
    { owner: number; removal: number; taking: Promise<unknown[]>; debt: number }
  >();
  const forgetEndedEndings = () => {
    for (const [id, begun] of outstanding) if (begun.owner !== generation) outstanding.delete(id);
  };

  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  const owed = () => unremoved || uncleaned || freshWipePending;
  const isIncomplete = () => tokens === null && owed();
  /** Runs `change`, and tells subscribers if `wipeIncomplete()` changed with it. */
  const reporting = <T>(change: () => T): T => {
    const before = isIncomplete();
    const result = change();
    if (isIncomplete() !== before) tell();
    return result;
  };
  const publish = (next: SessionSnapshot) => {
    if (next.status === snapshot.status && next.userId === snapshot.userId) return;
    snapshot = next;
    tell();
  };

  /** Rule 1: each access starts when the previous one has finished, whatever its outcome. */
  let keychain: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(access: () => Promise<T>): Promise<T> => {
    const run = keychain.then(access, access);
    keychain = run.catch(() => {});
    return run;
  };

  // Rule 3. Every write and removal of the marker goes through `takeMarkerAway` and `markerWritten`, so that what
  // this manager believes (`markerAway`) can never be newer than the file: a write that a removal overtook does not
  // count, even when the write finished first.
  /** Synchronous up to the file delete; answers the delete's failure. */
  const takeMarkerAway = (): Promise<unknown[]> => {
    if (!installMarker) return Promise.resolve([]);
    markerAway = true;
    removals += 1;
    const mine = removals;
    return installMarker.remove().then(
      () => {
        if (mine === removals) markerStuck = false;
        return [];
      },
      (error: unknown) => {
        if (mine === removals) markerStuck = true;
        return [error];
      },
    );
  };
  /** Runs `write`, which ends with the marker written; it counts as back only if no removal came meanwhile. */
  const markerWritten = async (write: () => Promise<void>): Promise<void> => {
    const before = removals;
    await write();
    if (removals === before) markerAway = false;
  };
  /** Only inside a step, and only while the Keychain holds nothing old. Answers the write's failure. */
  const giveMarkerBack = async (): Promise<unknown[]> => {
    if (!markerAway || !installMarker) return [];
    try {
      // checks that the file is there (device/install-marker-file.ts)
      await markerWritten(() => installMarker.write());
      return [];
    } catch (error) {
      return [error];
    }
  };
  /** Rule 7: what the error tells the person about restarting. */
  const restartIsSafe = () => !markerStuck && !(uncleaned && record.unrecorded());
  const incomplete = (failures: readonly unknown[]) =>
    new WipeIncompleteError(failures, restartIsSafe());
  /**
   * Inside a step: deletes the session item (`taking` is the marker's removal, started when the wipe was asked).
   * The marker comes back when the delete worked; a marker that will not come back is harmless then (the Keychain is
   * empty) and is written again by the next sign-in before its own write.
   */
  const clearOrDoubt = async (taking: Promise<unknown[]>): Promise<unknown[]> => {
    const markerFailures = await taking;
    try {
      await store.clear();
      reporting(() => (unremoved = false));
      markerStuck = false; // nothing old left for a restart to open
      await giveMarkerBack();
      return [];
    } catch (error) {
      reporting(() => (unremoved = true));
      return [error, ...markerFailures];
    }
  };
  /** Inside a step: runs the fresh-install wipe again when this launch's failed (it deletes every item). */
  const settleFreshWipe = async (): Promise<unknown[]> => {
    if (!freshWipePending) return [];
    try {
      await markerWritten(async () => {
        await beforeFirstRead?.(); // deletes every item, then writes the marker
      });
      markerStuck = false;
      reporting(() => {
        unremoved = false;
        freshWipePending = false;
      });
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
  /** Makes `run` the last wipe: later sign-ins and wipes wait for it. A caller that does not await gets no warning. */
  const track = (run: Promise<void>): Promise<void> => {
    const tracked = run.finally(() => {
      if (wiping === tracked) wiping = null;
    });
    tracked.catch(() => {});
    wiping = tracked;
    return tracked;
  };

  /** Ends the session: memory at once, then the marker (rule 3), then the Keychain in its turn, then the cleaners. */
  const endSession = (): Promise<void> => {
    generation += 1;
    tokens = null;
    issued = new Set();
    inflight = null;
    holder = null;
    const taking = takeMarkerAway();
    const debt = record.owe(); // rule 8: on disk before anything is cleared
    const previous = wiping;
    const tracked = track(
      (async () => {
        await previous?.catch(() => {});
        // Queued after every write asked for before this wipe, so none of them can land after it.
        const failures = await inOrder(() => clearOrDoubt(taking));
        const cleaning = await runCleaners();
        reporting(() => (uncleaned = cleaning.length > 0));
        if (cleaning.length === 0) await record.settle(debt);
        failures.push(...cleaning);
        if (failures.length > 0) throw incomplete(failures);
      })(),
    );
    // Told last: a subscriber that signs in at once already finds this wipe to wait for.
    publish({ status: "signedOut", userId: null });
    return tracked;
  };
  const wipe = (): Promise<void> => {
    wipesAsked += 1;
    return endSession();
  };

  /** For the paths where the session ended by itself: the caller hears SessionEndedError, not the wipe's details. */
  const wipeQuietly = () => wipe().catch(() => {});

  /**
   * Rule 2: a step that writes `next` for `owner` and, only if that generation is still current after the write,
   * runs `commit` (synchronously, in the same step). False when the generation ended before or during the write.
   * `prepare` runs first in the same step. A write that failed may have left anything behind: it is deleted in the
   * same step (or, when that fails too, reported, and the missing marker has the next launch delete it).
   */
  const writeFor = (
    owner: number,
    next: TokenSet,
    commit: () => void,
    prepare?: () => Promise<void>,
  ): Promise<boolean> =>
    inOrder(async () => {
      if (owner !== generation) return false;
      await prepare?.();
      if (owner !== generation) return false;
      try {
        await store.save(next);
      } catch (error) {
        await clearOrDoubt(takeMarkerAway());
        throw error;
      }
      if (owner !== generation) return false; // the wipe that ended it took the marker and deletes after this step
      commit();
      return true;
    });

  const finishWipe = (): Promise<void> => {
    const owner = generation;
    if (holder === owner) return Promise.resolve(); // signed in, or a sign-in is being written: nothing old to finish
    // Asked again while one runs (the session ended by itself, a sign-out, "Try again", a sign-in): the same one.
    if (finishing && finishing.owner === owner) return finishing.run;
    const previous = wiping;
    // Tracked as a wipe, so a sign-in asked meanwhile waits for it and its cleaners never touch the next session.
    const tracked = track(
      (async () => {
        await previous?.catch(() => {});
        if (!isIncomplete() || owner !== generation || holder === owner) return;
        const failures = await inOrder(async () => {
          if (owner !== generation) return []; // signed in since: that sign-in settled the Keychain
          const found = await settleFreshWipe();
          if (unremoved) found.push(...(await clearOrDoubt(takeMarkerAway())));
          return found;
        });
        if (uncleaned && owner === generation) {
          const debt = record.owe(); // again: the first one may not have reached the disk
          const cleaning = await runCleaners(owner);
          if (owner === generation) reporting(() => (uncleaned = cleaning.length > 0));
          if (cleaning.length === 0 && owner === generation) await record.settle(debt);
          failures.push(...cleaning);
        }
        if (failures.length > 0) throw incomplete(failures);
      })(),
    );
    finishing = { owner, run: tracked };
    const done = () => {
      if (finishing?.run === tracked) finishing = null;
    };
    void tracked.then(done, done);
    return tracked;
  };

  /** Rule 5: one clock for everything a sign-in waits for. */
  const deadline = () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new WipeStillRunningError(restartIsSafe())), wipeWaitMs);
    });
    late.catch(() => {});
    return {
      within: <T>(work: Promise<T>): Promise<T> => Promise.race([work, late]),
      stop: () => clearTimeout(timer),
    };
  };

  /**
   * Rule 8, at launch: every cleaner runs again when an earlier launch may owe one. Tracked as a wipe, so a sign-in
   * waits for it; the launch waits at most `wipeWaitMs`. Answers whether nothing is owed now.
   */
  const cleanAtLaunch = async (): Promise<boolean> => {
    if (!cleanedMarker) return true;
    const owner = generation;
    const run = track(
      (async () => {
        if (!(await record.owedAtLaunch())) return;
        const debt = record.owe();
        reporting(() => (uncleaned = true));
        const cleaning = await runCleaners(owner);
        if (owner !== generation) return; // a wipe came meanwhile: it runs every cleaner itself
        reporting(() => (uncleaned = cleaning.length > 0));
        if (cleaning.length === 0) await record.settle(debt);
      })(),
    );
    const clock = deadline();
    try {
      await clock.within(run);
    } catch {
      // Late, or failed: the signed-out screen says so (`wipeIncomplete`), and a sign-in waits for it.
    } finally {
      clock.stop();
    }
    return !uncleaned;
  };

  const signIn = async (next: TokenSet, before: Promise<void> | null, wipesAtAsk: number) => {
    const clock = deadline();
    let started: number | null = null;
    try {
      if (before) await clock.within(before.catch(() => {}));
      // The sign-in belongs to the moment it was asked: a wipe asked after that (a sign-out, a session that ended)
      // wins, also when it was queued behind an earlier wipe this sign-in was still waiting for.
      if (wipesAsked !== wipesAtAsk) throw new SignedOutError();
      if (tokens) void wipe(); // someone is signed in: their session goes first
      const asked = wipesAsked;
      // Every wipe in progress finishes first, a `finishWipe` begun meanwhile included: none of their cleaners may
      // run once this session is in. Their failures are settled below.
      for (let pending = wiping; pending; pending = wiping)
        await clock.within(pending.catch(() => {}));
      if (owed()) await clock.within(finishWipe()); // rule 4: throws WipeIncompleteError while it cannot be done
      if (wipesAsked !== asked) throw new SignedOutError();
      generation += 1;
      started = generation;
      holder = started;
      const kept = await clock.within(
        writeFor(
          started,
          next,
          () => {
            tokens = next;
            issued = new Set([next.accessToken]);
            publish({ status: "signedIn", userId: next.userId });
          },
          async () => {
            // Settled before this step, but owed again (this launch's restore failed after it): not now.
            if (owed()) throw incomplete([]);
            // The Keychain holds nothing old here: the marker comes back before the new session is written.
            const failures = await giveMarkerBack();
            if (failures.length > 0) throw incomplete(failures);
          },
        ),
      );
      if (!kept) throw new SignedOutError();
    } catch (error) {
      if (started !== null && holder === started) holder = null;
      // Gave up while its write was queued or under way: ended like a session, so that write is never kept.
      if (error instanceof WipeStillRunningError && started !== null && started === generation)
        void endSession();
      throw error;
    } finally {
      clock.stop();
    }
  };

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
      let kept: boolean;
      try {
        // The Keychain first, then use.
        kept = await writeFor(started, next, () => {
          tokens = next;
          issued.add(next.accessToken);
        });
      } catch {
        // The old refresh token is spent and the new pair cannot be kept: fail closed rather than run on a session
        // that would not survive a restart.
        if (started === generation) await wipeQuietly();
        throw new SessionEndedError();
      }
      if (!kept) throw new SignedOutError();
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
        const cleaned = await cleanAtLaunch(); // rule 8: before anything is read
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          // The fresh-install wipe goes through the same queue as every other Keychain access.
          const read = inOrder(async () => {
            try {
              await beforeFirstRead?.();
            } catch (error) {
              reporting(() => (freshWipePending = true)); // the signed-out screen says so, and offers to try again
              throw error;
            }
            return cleaned ? store.load() : null; // a cleaner still owed: no session is opened over it
          });
          const late = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("The Keychain did not answer.")), readWaitMs);
          });
          stored = await Promise.race([read, late]); // rule 9
        } catch {
          stored = null; // unreadable now; nothing is deleted, the next launch tries again
        } finally {
          clearTimeout(timer);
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

    adopt(next) {
      const tracked = signIn(next, signingIn, wipesAsked).finally(() => {
        if (signingIn === tracked) signingIn = null;
      });
      signingIn = tracked;
      return tracked;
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
    person: (accessToken) => (tokens && issued.has(accessToken) ? tokens.userId : null),
    epoch: () => generation,
    wipe,
    markEnding() {
      if (!tokens) return null;
      const taking = takeMarkerAway(); // its failure is seen by the wipe that follows (rule 7)
      const debt = record.owe(); // rule 8: a kill before the wipe leaves the cleaners owed
      forgetEndedEndings();
      const id = ++endings;
      outstanding.set(id, { owner: generation, removal: removals, taking, debt });
      return id;
    },
    callOffEnding(id) {
      const called = id === null ? undefined : outstanding.get(id);
      if (id === null || called === undefined) return Promise.resolve(); // unknown, called off, or its generation ended
      outstanding.delete(id);
      forgetEndedEndings();
      // Rule 3: the same session, still in, no removal since (a wipe or a later ending takes the marker away too, and
      // the marker write does not count when one comes while it runs), and no other ending of this generation
      // outstanding (one begun before this one: a sign-out that has not wiped yet). Nothing was cleared: no cleaner
      // owed.
      const alone = () => ![...outstanding.values()].some((other) => other.owner === called.owner);
      const same = () =>
        called.owner === generation && tokens !== null && called.removal === removals && alone();
      return inOrder(async () => {
        await called.taking;
        if (!same()) return;
        await giveMarkerBack();
        if (same()) await record.settle(called.debt);
      }).catch(() => {});
    },
    wipeIncomplete: isIncomplete,
    finishWipe,
  };
}
