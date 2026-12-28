import { ERROR_MESSAGES } from "@cellr/domain";
import { ApiError } from "../api/client";
import { SignInError, type SignInFailure } from "../auth/auth-errors";
import { WipeIncompleteError, WipeStillRunningError } from "../auth/session";

/**
 * The proof's scanner wording below is still English only; its screens (WP4, WP5) bring it into the catalogue. API
 * errors use the domain's own sentences, so a code reads the same on the web and on the phone.
 *
 * The sign-in screen's wording is translated: `signInMessage` answers a key of the catalogue (i18n/catalog.ts),
 * which the screen reads with `useTranslations()`, in Dutch or English.
 */
export const NETWORK_MESSAGE = "You seem to be offline. Check your connection and try again.";

/** A sentence for the sign-in screen, as its full key in the catalogue. */
export type SignInMessageKey =
  | `errors.${"RATE_LIMITED" | "OTP_INVALID" | "PIN_INVALID" | "SIGNUP_CLOSED" | "INTERNAL" | "network"}`
  | `mobile.security.signIn.${"checkFailed" | "updateRequired"}`
  | `mobile.security.wipe.${"stillRunning" | "incomplete" | "lastAccountMayRemain"}`;

const SIGN_IN_MESSAGES: Record<SignInFailure, SignInMessageKey> = {
  RATE_LIMITED: "errors.RATE_LIMITED",
  OTP_INVALID: "errors.OTP_INVALID",
  PIN_INVALID: "errors.PIN_INVALID",
  NETWORK: "errors.network",
  // The web's own sentence for an address that is not on the list (contract §3.1 step 3, S5: an owner decision).
  SIGNUP_CLOSED: "errors.SIGNUP_CLOSED",
  // Not the web's sentence: that one says to reload the page, and the app asks for the check afresh every time.
  CHECK_FAILED: "mobile.security.signIn.checkFailed",
  UPDATE_REQUIRED: "mobile.security.signIn.updateRequired",
  INTERNAL: "errors.INTERNAL",
};

/**
 * What a failed sign-in (code or PIN) says. Restarting is offered only where it cannot bring the last account back
 * (auth/session.ts, rule 7: the error's `restartIsSafe`):
 * - a sign-in that gave up waiting for the last sign-out to finish: nothing was stored (`stillRunning`);
 * - a sign-in refused because the last wipe is not finished (rule 4): nothing was stored (`incomplete`);
 * - either of those when a restart could open the last account again: no restart advice (`lastAccountMayRemain`).
 */
export function signInMessage(error: unknown): SignInMessageKey {
  if (error instanceof WipeStillRunningError || error instanceof WipeIncompleteError) {
    if (!error.restartIsSafe) return "mobile.security.wipe.lastAccountMayRemain";
    return error instanceof WipeStillRunningError
      ? "mobile.security.wipe.stillRunning"
      : "mobile.security.wipe.incomplete";
  }
  return SIGN_IN_MESSAGES[error instanceof SignInError ? error.failure : "INTERNAL"];
}

export function apiMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return ERROR_MESSAGES.INTERNAL;
  if (error.code === "NETWORK") return NETWORK_MESSAGE;
  return error.serverMessage ?? ERROR_MESSAGES[error.code];
}

// The scanner's words are in features/add/copy.ts (WP5), in English and Dutch.
