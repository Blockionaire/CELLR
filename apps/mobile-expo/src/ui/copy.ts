import {
  ERROR_MESSAGES,
  formatVintage,
  type AddBottlesResult,
  type ScanResult,
} from "@cellr/domain";
import { ApiError } from "../api/client";
import { SignInError, type SignInFailure } from "../auth/auth-errors";
import { WipeIncompleteError, WipeStillRunningError } from "../auth/session";
import type { ScanDraft } from "../scan/store";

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

/** Why a photo could not be read (ScanResult.reason). The photo itself was kept by the server either way. */
const UNREAD_MESSAGES: Record<NonNullable<ScanResult["reason"]>, string> = {
  "ai-off": "Reading labels is switched off here. The photo was kept.",
  "ai-down": "The label reader is not answering right now. Try again in a moment.",
  limit: "This household has reached its scan limit for now. Try again later.",
  budget: "Label reading is paused for now. Try again later.",
  consent:
    "Reading the label needs your permission to send the photo to the AI. The photo was kept.",
  "not-a-label": "That does not look like a wine label. Try another photo.",
};

export function unreadMessage(reason: ScanResult["reason"]): string {
  return reason ? UNREAD_MESSAGES[reason] : "The label could not be read. Try another photo.";
}

/** What the screen says once the add has an answer, first time or repeated (AddBottlesResult.replayed). */
/** What was saved, from the server's answer: after a replay this is the first add's wine and year, not the last choice. */
export function savedWine(saved: AddBottlesResult): string {
  return `${saved.wine.producer} · ${saved.wine.name} · ${formatVintage(saved.year)}`;
}

export function savedMessage(saved: AddBottlesResult): string {
  if (saved.replayedDifferent)
    return "This bottle had already been added, as shown here. Nothing was added or changed now.";
  if (saved.replayed)
    return "Saved. The first try had gone through; trying again added no second bottle.";
  return "Saved.";
}

/** Under a failed save: why trying again is safe. */
export const SAVE_RETRY_NOTE =
  "It may have been saved already. Trying again cannot add a second bottle: it is sent with the same key.";

/**
 * The scanner's way out, named for what it does (scan/flow.ts, `leave`). During a save it does not cancel anything:
 * the request goes on and the scan is kept with its key, so it never says "Cancel" then.
 */
export function leaveLabel(draft: Pick<ScanDraft, "busy" | "saved" | "attempts"> | null): string {
  if (draft?.saved) return "Done";
  if (draft?.busy === "saving") return "Leave (saving continues)";
  if (draft && draft.attempts > 0) return "Leave (the scan is kept)";
  return "Cancel";
}
