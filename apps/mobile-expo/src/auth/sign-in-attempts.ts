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
 *
 * An attempt's OWN adoption changes hands too: `adopt` moves the generation before its Keychain write is done. From
 * the moment `adoptFor` hands the session over, that change is the attempt's own, so it stays current: a write that
 * fails, or a sign-in that gives up waiting, is shown for it (`runAttempt`), never taken for a stale answer.
 */
export interface SignInAttempt {
  /** Aborted when the attempt is overtaken by a newer one or cancelled. */
  readonly signal: AbortSignal;
  /**
   * Still the latest attempt, not cancelled, and the session has not changed hands since it began, other than by this
   * attempt's own adoption.
   */
  current(): boolean;
  /** A newer attempt began, or the screen cancelled this one: what it shows is no longer this attempt's. */
  overtaken(): boolean;
  /** Its session is being handed to `adopt` (only `adoptFor` calls this): what changes hands now is its own doing. */
  adopting(): void;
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
      let own = false;
      const overtaken = () => id !== latest || controller.signal.aborted;
      return {
        signal: controller.signal,
        overtaken,
        current: () => !overtaken() && (own || session.epoch() === epoch),
        adopting: () => void (own = true),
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
  attempt.adopting();
  await session.adopt(tokens);
  return true;
}

/** What the sign-in screen shows of an attempt: busy while it runs, and its failure. */
export interface AttemptView {
  busy(on: boolean): void;
  failed(failure: unknown): void;
}

/**
 * The sign-in screen's step: one attempt, whose failure is shown only while it is still the current one (an
 * overtaken attempt's failure, or one from after the session changed hands, says nothing), and whose busy state is
 * cleared only while no newer attempt has taken over. A failure of its own adoption is the current attempt's.
 */
export async function runAttempt(
  attempts: SignInAttempts,
  work: (attempt: SignInAttempt) => Promise<void>,
  view: AttemptView,
): Promise<void> {
  const attempt = attempts.begin();
  view.busy(true);
  try {
    await work(attempt);
  } catch (failure) {
    if (attempt.current()) view.failed(failure);
  } finally {
    if (!attempt.overtaken()) view.busy(false);
  }
}
