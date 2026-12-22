import type { SessionManager } from "./session";
import type { TokenSet } from "./tokens";

/**
 * ONE SIGN-IN ATTEMPT AT A TIME, AND ONLY THE CURRENT ONE IS ADOPTED.
 *
 * Every step of signing in (asking for a code, checking it, the PIN) is an attempt. An attempt is overtaken when a
 * newer one begins, when the screen gives up on it (another address, the screen going away: `cancel`), or when the
 * session changes hands meanwhile (`SessionManager.epoch()`: a wipe, or a sign-in that got there first). An overtaken
 * attempt's answer is ignored, and its session is never handed to `adopt` (`adoptFor`). Its network call is aborted
 * where the call takes a signal (the PIN); an e-mail code answer that comes late is simply not used.
 */
export interface SignInAttempt {
  /** Aborted when the attempt is overtaken by a newer one or cancelled. */
  readonly signal: AbortSignal;
  /** Still the latest attempt, not cancelled, and the session has not changed hands since it began. */
  current(): boolean;
  /** A newer attempt began, or the screen cancelled this one: what it shows is no longer this attempt's. */
  overtaken(): boolean;
}

export interface SignInAttempts {
  begin(): SignInAttempt;
  /** The screen gives up on whatever attempt is running (another address, the screen going away). */
  cancel(): void;
}

export function createSignInAttempts(session: Pick<SessionManager, "epoch">): SignInAttempts {
  let latest = 0;
  let running: AbortController | null = null;
  return {
    begin() {
      running?.abort();
      const id = ++latest;
      const epoch = session.epoch();
      const controller = new AbortController();
      running = controller;
      const overtaken = () => id !== latest || controller.signal.aborted;
      return {
        signal: controller.signal,
        overtaken,
        current: () => !overtaken() && session.epoch() === epoch,
      };
    },
    cancel() {
      latest++;
      running?.abort();
      running = null;
    },
  };
}

/**
 * Gets a session for this attempt and hands it to `adopt` only while the attempt is still the current one. The check
 * and the call to `adopt` are one synchronous step: nothing can overtake the attempt in between. True when adopted.
 */
export async function adoptFor(
  attempt: SignInAttempt,
  session: Pick<SessionManager, "adopt">,
  obtain: (signal: AbortSignal) => Promise<TokenSet>,
): Promise<boolean> {
  const tokens = await obtain(attempt.signal);
  if (!attempt.current()) return false;
  await session.adopt(tokens);
  return true;
}
