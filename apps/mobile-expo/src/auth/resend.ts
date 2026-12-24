import { SignInError } from "./auth-errors";
import type { SignInAttempt } from "./sign-in-attempts";

/**
 * SENDING THE SIGN-IN CODE AGAIN. Supabase Auth's own limits decide whether a code is sent (how soon after the last
 * one, how many an hour); this wait only keeps a person from asking for the next one before the first can have
 * arrived, exactly as long as the web's sign-in waits (`RESEND_SECONDS` in
 * apps/web/src/features/auth/sign-in-form.tsx). What is said is the same for every address.
 */
export const RESEND_SECONDS = 30;

export interface ResendWait {
  /** A code was just sent (or refused as too many): the next one waits. */
  start(): void;
  /** Another address: nothing is waited for. */
  clear(): void;
  /** Whole seconds left; 0: a new code can be asked for. */
  left(): number;
  subscribe(listener: () => void): () => void;
}

/** The wait, by the clock and not by counting ticks: time spent in the mail app counts. */
export function createResendWait(now: () => number = Date.now): ResendWait {
  let until = 0;
  let left = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<() => void>();

  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  const update = () => {
    // Never longer than the wait itself, also when the phone's clock is set back meanwhile.
    const next = Math.min(RESEND_SECONDS, Math.max(0, Math.ceil((until - now()) / 1000)));
    if (next === 0) stop();
    if (next === left) return;
    left = next;
    for (const listener of [...listeners]) listener();
  };
  const run = () => {
    if (!timer && until > now() && listeners.size > 0) timer = setInterval(update, 500);
  };

  return {
    start() {
      until = now() + RESEND_SECONDS * 1000;
      update();
      run();
    },
    clear() {
      until = 0;
      update();
    },
    left: () => left,
    subscribe(listener) {
      listeners.add(listener);
      run();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) stop(); // the screen is gone: no timer is left behind
      };
    },
  };
}

/**
 * Asks for a code, the first or another one, as one attempt. True when it was sent and the screen is still waiting
 * for this one. A refusal for too many (Auth's own limit) starts the wait as well, so the next try is not refused at
 * once. An attempt that was overtaken (another address, the screen gone) starts nothing: that wait is not its own.
 */
export async function requestCode(
  attempt: Pick<SignInAttempt, "current">,
  wait: Pick<ResendWait, "start">,
  send: () => Promise<void>,
): Promise<boolean> {
  try {
    await send();
  } catch (failure) {
    if (attempt.current() && failure instanceof SignInError && failure.failure === "RATE_LIMITED")
      wait.start();
    throw failure;
  }
  if (!attempt.current()) return false;
  wait.start();
  return true;
}
