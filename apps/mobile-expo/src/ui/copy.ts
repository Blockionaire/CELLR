import { ERROR_MESSAGES } from "@cellr/domain";
import { ApiError } from "../api/client";
import { SignInError, type SignInFailure } from "../auth/auth-errors";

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

export function signInMessage(error: unknown): string {
  return SIGN_IN_MESSAGES[error instanceof SignInError ? error.failure : "INTERNAL"];
}

export function apiMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return ERROR_MESSAGES.INTERNAL;
  if (error.code === "NETWORK") return NETWORK_MESSAGE;
  return error.serverMessage ?? ERROR_MESSAGES[error.code];
}
