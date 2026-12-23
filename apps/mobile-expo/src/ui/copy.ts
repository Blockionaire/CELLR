import { ERROR_MESSAGES } from "@cellr/domain";
import { ApiError } from "../api/client";
import { SignInError, type SignInFailure } from "../auth/auth-errors";
import { WipeIncompleteError, WipeStillRunningError } from "../auth/session";

/**
 * The proof's wording, English only (the product's Dutch and English copy lives in the web app's messages; bringing
 * it here is on the TODO list in the README). API errors use the domain's own sentences, so a code reads the same
 * on the web and on the phone.
 */
export const NETWORK_MESSAGE = "You seem to be offline. Check your connection and try again.";

const SIGN_IN_MESSAGES: Record<SignInFailure, string> = {
  RATE_LIMITED: ERROR_MESSAGES.RATE_LIMITED,
  OTP_INVALID: ERROR_MESSAGES.OTP_INVALID,
  NETWORK: NETWORK_MESSAGE,
  // The web's own sentence for an address that is not on the list (contract §3.1 step 3, S5: an owner decision).
  SIGNUP_CLOSED: ERROR_MESSAGES.SIGNUP_CLOSED,
  INTERNAL: ERROR_MESSAGES.INTERNAL,
};

/**
 * Restarting is offered only where it cannot bring the last account back (auth/session.ts, rule 7: the error's
 * `restartIsSafe`).
 */
/** A sign-in that gave up waiting for the last sign-out to finish (auth/session.ts): nothing was stored. */
export const WIPE_STILL_RUNNING_MESSAGE =
  "The last sign-out is still clearing this device. Try again in a moment, or restart the app.";

/** A sign-in refused because the last wipe is not finished (auth/session.ts, rule 4): nothing was stored. */
export const WIPE_INCOMPLETE_MESSAGE =
  "The previous session is not fully removed from this iPhone yet, so nobody can sign in now. Try again in a moment; if it keeps failing, restart the app.";

/** Either of those, when a restart could open the last account again: no restart advice. */
export const LAST_ACCOUNT_MAY_REMAIN_MESSAGE =
  "The last account may still be on this iPhone: it could not be removed. Keep trying until this works, and do not hand the phone to anyone else before then. Restarting the app would not remove it.";

export function signInMessage(error: unknown): string {
  if (error instanceof WipeStillRunningError || error instanceof WipeIncompleteError) {
    if (!error.restartIsSafe) return LAST_ACCOUNT_MAY_REMAIN_MESSAGE;
    return error instanceof WipeStillRunningError
      ? WIPE_STILL_RUNNING_MESSAGE
      : WIPE_INCOMPLETE_MESSAGE;
  }
  return SIGN_IN_MESSAGES[error instanceof SignInError ? error.failure : "INTERNAL"];
}

export function apiMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return ERROR_MESSAGES.INTERNAL;
  if (error.code === "NETWORK") return NETWORK_MESSAGE;
  return error.serverMessage ?? ERROR_MESSAGES[error.code];
}

// The scanner's words are in features/add/copy.ts (WP5), in English and Dutch.
