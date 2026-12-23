import { ERROR_HTTP_STATUS, type ErrorCode } from "@cellr/domain";
import { ApiError } from "../../api/client";
import type { SessionManager } from "../../auth/session";
import { SessionEndedError, SignedOutError } from "../../auth/tokens";

/**
 * DELETING THE ACCOUNT, INSIDE THE APP (App Store guideline 5.1.1(v); docs/mobile/NATIVE-APP-PLAN.md §4). The
 * server does the work in one request (`DELETE /me { email }`, server/account/service.ts). This decides what the
 * phone does around it, so that nobody stays signed in to a deleted account and nobody is left wondering:
 *
 * 1. BEFORE IT IS SENT, the install marker is taken away (`markEnding`, auth/session.ts rule 3): if the app is killed
 *    while the server deletes, the next launch deletes the stored session before it reads it, instead of opening a
 *    deleted account. After a certain refusal (3) it is put back (`callOffEnding`), so the next launch is still
 *    signed in, unless a sign-out began meanwhile (it stands). Not after anything else (4), even when the sign-in
 *    still works: the deletion may still be under way.
 * 2. DELETED (2xx): the whole device is wiped through the session manager, as a sign-out does (the Keychain item,
 *    every cleaner: the answers, the scan, the photo files, the image caches). The guard then shows the sign-in
 *    screen. Not `POST /auth/sign-out`: the server has ended this token's session already.
 * 3. REFUSED with a reason, before the sign-in was deleted: a known code with its own status (REFUSED_BEFORE): 409 only
 *    owner of a shared household, 422 the address, 403 switched off here, 429, and 409 ACCOUNT_NOT_DELETED, which the
 *    server sends only when Supabase Auth certainly refused to delete the sign-in (server/privileged/account.ts).
 *    Certain, the sign-in still exists. Shown in the server's words; the person may try again. Never a 5xx, whatever
 *    its sentence: an older server answered INTERNAL "We couldn't finish deleting your account" also when Auth's
 *    answer was lost after it had deleted.
 * 4. ANYTHING ELSE (the connection dropped, any 5xx, a 404, a code or status this app does not know): it may have
 *    happened. The phone then asks Supabase Auth to renew the session, once, at once. Deleting the account deletes
 *    its sessions, so a refused renewal means the sign-in is gone: the session manager wipes the device, and the
 *    person is told. A renewal that works means the account is still there: the person may try again (the server
 *    carries on where it stopped). No answer to that either: the screen says so plainly, and offers to check again
 *    or to sign out of this iPhone. Nothing is resent behind the person's back.
 * 5. The session ending meanwhile (a 401 whose renewal was refused): the sign-in is gone; the device is wiped already.
 */

export type DeletionState =
  | { step: "idle" }
  | { step: "sending" }
  /** Certain: the account is still there. `error` says why (the CONFLICT names the households to sort out). */
  | { step: "refused"; error: unknown }
  /** No answer, and no way to check yet (offline). */
  | { step: "uncertain"; error: unknown }
  | { step: "checking" }
  /** Checked after no answer: the sign-in still works, so the account is still there. */
  | { step: "stillThere" }
  /** Deleted, and this device wiped. `wipeIncomplete`: part of the wipe failed (the sign-in screen says so too). */
  | { step: "deleted"; wipeIncomplete: boolean }
  /** The sign-in stopped working while deleting or checking: signed out, and the account is most likely gone. */
  | { step: "ended"; wipeIncomplete: boolean };

export interface AccountDeletion {
  state(): DeletionState;
  subscribe(listener: () => void): () => void;
  /** Sends the deletion, once; after no answer, checks once. Refused (answers the current state) while busy or done. */
  delete(email: string): Promise<DeletionState>;
  /** After no answer: checks again whether the sign-in still works. */
  check(): Promise<DeletionState>;
}

const sessionGone = (error: unknown): boolean =>
  error instanceof SignedOutError || error instanceof SessionEndedError;

/** The refusals that come before the sign-in is deleted (3), an allowlist; every other failure may have deleted it (4). */
const REFUSED_BEFORE = new Set([
  "VALIDATION",
  "CONFLICT",
  "FORBIDDEN",
  "RATE_LIMITED",
  "ACCOUNT_NOT_DELETED",
]);

/** Certain that the sign-in was not deleted: a refusal of (3), with exactly the status the contract gives its code. */
export function certainlyRefused(error: unknown): boolean {
  if (!(error instanceof ApiError) || !REFUSED_BEFORE.has(error.code)) return false;
  return error.status === ERROR_HTTP_STATUS[error.code as ErrorCode];
}

export function createAccountDeletion(deps: {
  /** `DELETE /me { email }` (api/me.ts). */
  send: (email: string) => Promise<void>;
  session: Pick<
    SessionManager,
    "markEnding" | "callOffEnding" | "wipe" | "finishWipe" | "renew" | "epoch"
  >;
}): AccountDeletion {
  const { session } = deps;
  let state: DeletionState = { step: "idle" };
  const listeners = new Set<() => void>();
  const set = (next: DeletionState): DeletionState => {
    state = next;
    for (const listener of [...listeners]) listener();
    return next;
  };
  const busy = () =>
    state.step === "sending" ||
    state.step === "checking" ||
    state.step === "deleted" ||
    state.step === "ended";

  /** Wipes this device for the session `started`, or, when that one ended by itself, makes sure its wipe finished. */
  async function wipeFor(started: number): Promise<boolean> {
    try {
      if (session.epoch() === started) await session.wipe();
      else await session.finishWipe();
      return false;
    } catch {
      return true; // WipeIncompleteError: the signed-out screen says so as well (useWipeIncomplete)
    }
  }

  /** The session manager ended the session (a refused renewal) and wiped: make sure that wipe finished. */
  async function ended(): Promise<DeletionState> {
    let wipeIncomplete = false;
    try {
      await session.finishWipe();
    } catch {
      wipeIncomplete = true;
    }
    return set({ step: "ended", wipeIncomplete });
  }

  async function check(): Promise<DeletionState> {
    if (state.step !== "uncertain") return state;
    const { error } = state;
    set({ step: "checking" });
    try {
      await session.renew();
      return set({ step: "stillThere" });
    } catch (renewal) {
      if (sessionGone(renewal)) return ended();
      return set({ step: "uncertain", error }); // Auth not reached either: still unknown
    }
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    check,
    async delete(email) {
      if (busy()) return state;
      const started = session.epoch();
      const ending = session.markEnding(); // rule 1: a launch after a kill from here on opens no account
      set({ step: "sending" });
      try {
        await deps.send(email);
      } catch (error) {
        if (sessionGone(error)) return ended();
        if (certainlyRefused(error)) {
          await session.callOffEnding(ending); // certain: the account is there, and the next launch opens it again
          return set({ step: "refused", error });
        }
        set({ step: "uncertain", error });
        return check();
      }
      return set({ step: "deleted", wipeIncomplete: await wipeFor(started) });
    },
  };
}
