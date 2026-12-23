import { CLIENT_PERSON_HEADER } from "@cellr/domain";
import { bearer, CONSENT_AWARE, deadline, type Fetch } from "../api/client";
import type { SessionManager } from "./session";

/**
 * SIGN-OUT (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.5).
 *
 * 1. Tell the server, so the refresh token stops working: `POST /api/v1/auth/sign-out` with the bearer token (server
 *    change S1). That route only ends a session whose access token it can verify, so the token is renewed first when
 *    it is about to expire (the session manager's `accessToken()`).
 * 2. A 401 means the server could not verify the token (expired by its clock, or no longer accepted) and has ended
 *    NOTHING. The client renews once, through the session manager's single-flight renewal, and asks once more with
 *    the new token. A second 401 is not argued with.
 * 3. ALWAYS wipe this device, also when the steps above failed or the phone is offline: the Keychain item, the tokens
 *    in memory and every cache a cleaner speaks for. Nothing of this account may be visible to the next one. The
 *    wipe is this session's: when the session already ended meanwhile (its renewal was refused, and the session
 *    manager wiped), it is not run again, because by then it could end the next person's session; but when that
 *    wipe could not remove the Keychain item, the delete is tried again, and a failure reaches the screen.
 *
 * The access token already issued stays valid until it expires (register risk R-NAT-1); the wipe deletes this
 * device's copy.
 */

/** How long sign-out waits for the server before it wipes anyway. */
export const SIGN_OUT_TIMEOUT_MS = 8_000;

export interface SignOutResult {
  /**
   * False when the server did not confirm it (offline, timeout, an error, a token it refused twice): only this
   * device was signed out, and the refresh token may still work until Supabase Auth expires it.
   */
  serverSessionEnded: boolean;
}

/**
 * What the server said. `ended`: a 2xx, the token's session is over. `unauthenticated`: a 401, the server could not
 * verify the token and ended nothing.
 */
export type ServerSignOutAnswer = "ended" | "unauthenticated";

export type EndServerSession = (
  accessToken: string,
  signal: AbortSignal,
  /** Whose session the token is (session.ts `person`), sent as the person header; null sends none. */
  person?: string | null,
) => Promise<ServerSignOutAnswer>;

/** Asks the server to end the token's session. Rejects on no answer, or on one that is neither 2xx nor 401. */
export function createServerSignOut(options: { baseUrl: string; fetch?: Fetch }): EndServerSession {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  return async (accessToken, signal, person = null) => {
    const response = await doFetch(`${options.baseUrl}/api/v1/auth/sign-out`, {
      method: "POST",
      headers: {
        authorization: bearer(accessToken),
        ...CONSENT_AWARE,
        ...(person !== null ? { [CLIENT_PERSON_HEADER]: person } : {}),
      },
      credentials: "omit",
      signal,
    });
    if (response.ok) return "ended";
    if (response.status === 401) return "unauthenticated";
    throw new Error(`sign-out answered ${response.status}`);
  };
}

export async function signOut(options: {
  session: Pick<
    SessionManager,
    "accessToken" | "renew" | "wipe" | "epoch" | "finishWipe" | "markEnding"
  > &
    Partial<Pick<SessionManager, "person">>;
  endServerSession: EndServerSession;
  timeoutMs?: number;
}): Promise<SignOutResult> {
  const { session, endServerSession } = options;
  const started = session.epoch(); // the session this sign-out is for
  // Before anything that can take time: if the app is killed while the server is asked, the next launch deletes this
  // session instead of opening it. The tokens stay in memory, to end the session on the server.
  session.markEnding();
  const { signal, done } = deadline(options.timeoutMs ?? SIGN_OUT_TIMEOUT_MS);
  let serverSessionEnded = false;
  try {
    // One clock for every step: a renewal or a request that hangs must not hold the wipe up.
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(new Error("sign-out timed out")));
    });
    aborted.catch(() => {});
    const inTime = <T>(work: Promise<T>): Promise<T> => Promise.race([work, aborted]);

    const first = await inTime(session.accessToken());
    // Right before each attempt: still the session this sign-out is for, and its person known for this very token.
    // Otherwise nothing is sent (never a bearer without its person); the local clean-up below runs regardless.
    const named = (token: string): string | null => {
      if (session.epoch() !== started) throw new Error("the session changed meanwhile");
      if (!session.person) return null;
      const person = session.person(token);
      if (person === null) throw new Error("the token is no longer this session's");
      return person;
    };
    let answer = await inTime(endServerSession(first, signal, named(first)));
    if (answer === "unauthenticated") {
      // `renew(first)` hands back the current token when another caller has renewed in the meantime, so this is
      // never a second renewal with a refresh token that was just spent.
      const renewed = await inTime(session.renew(first));
      answer = await inTime(endServerSession(renewed, signal, named(renewed)));
    }
    serverSessionEnded = answer === "ended";
  } catch {
    // Offline, too slow, a server error, or the session was already over (the renewal was refused, and the session
    // manager has wiped). The wipe below runs regardless.
  } finally {
    done();
    // Still the same session: wipe it. Otherwise it was wiped when it ended, and someone else may be signed in now.
    if (session.epoch() === started) await session.wipe();
    // It ended by itself (a refused renewal wiped quietly): make sure that wipe reached the Keychain, and say so if
    // it did not (WipeIncompleteError reaches the sign-out screen).
    else await session.finishWipe();
  }
  return { serverSessionEnded };
}
