import { ERROR_CODES, isGuessablePin, PinSchema, type PinStatus } from "@cellr/domain";
import { ApiError, NotSentError } from "../../api/client";

/** A PIN is six digits; anything typed is cut to that. */
export const PIN_LENGTH = 6;
export const pinDigits = (text: string): string => text.replace(/\D/g, "").slice(0, PIN_LENGTH);

/**
 * Why a new PIN cannot be used, as a key of the catalogue, or null when it can. The same rule as the server's
 * (`PinSchema` in @cellr/domain), checked first so that a guessable PIN is never sent.
 */
export type PinProblem = "errors.known.sixDigits" | "pin.tooEasy" | "pin.noMatch";

/** What the pad shakes for: the PIN itself was not taken. Not for a lost connection or a server that failed. */
const PIN_REFUSALS: ReadonlySet<string> = new Set([
  "errors.PIN_INVALID",
  "errors.known.sixDigits",
  "pin.tooEasy",
  "pin.noMatch",
]);
export const pinRefused = (problem: string | null): boolean =>
  problem !== null && PIN_REFUSALS.has(problem);

export function chosenPinProblem(pin: string): PinProblem | null {
  if (!/^\d{6}$/.test(pin)) return "errors.known.sixDigits";
  if (isGuessablePin(pin) || !PinSchema.safeParse(pin).success) return "pin.tooEasy";
  return null;
}

export function confirmedPinProblem(first: string, second: string): PinProblem | null {
  return first === second ? null : "pin.noMatch";
}

/**
 * What the status says and what its main button offers, as keys of the catalogue (the web's own, pin-section.tsx). A
 * PIN switched off after five wrong tries (`locked`) says so: it no longer works, and a new one replaces it.
 */
export function pinStatusKeys(status: Pick<PinStatus, "enabled" | "locked">): {
  text: "pin.sectionOn" | "pin.sectionLocked" | "pin.sectionOff";
  action: "pin.change" | "pin.setNew" | "pin.offerYes";
} {
  if (status.enabled) return { text: "pin.sectionOn", action: "pin.change" };
  if (status.locked === true) return { text: "pin.sectionLocked", action: "pin.setNew" };
  return { text: "pin.sectionOff", action: "pin.offerYes" };
}

/**
 * An API failure on this screen, as a key of the catalogue: the web's own sentence for its code. Not for a failed robot
 * check, where the web says to reload the page.
 */
export type ApiErrorKey =
  `errors.${(typeof ERROR_CODES)[number] | "network"}` | "mobile.security.signIn.checkFailed";

export function apiErrorKey(error: unknown): ApiErrorKey {
  if (!(error instanceof ApiError)) return "errors.INTERNAL";
  if (error.code === "NETWORK") return "errors.network";
  if (error.code === "CHECK_FAILED") return "mobile.security.signIn.checkFailed";
  return `errors.${error.code}`;
}

/**
 * A PIN change that failed this way may have been saved: no answer, a cut-off one, or a server error. Its code is used
 * up either way (one proof, one change: contract §3.1.2), so the next change asks for a new code, and the screen says
 * why. A refusal with a reason (the PIN too easy, a code needed) saved nothing.
 */
export function changeMayHaveBeenSaved(error: unknown): boolean {
  if (error instanceof NotSentError) return false;
  return !(error instanceof ApiError) || error.code === "NETWORK" || error.code === "INTERNAL";
}

/**
 * What the screen knows after a PIN change whose answer was lost at `lostAt` (ms, as `Date.now()`; null: none), from
 * the status it holds, read at `statusAt` (the query's `dataUpdatedAt`). Only a status read after the loss tells
 * whether the code is used up, so the screen reads it again at once; until it has, another PIN is not taken: the next
 * change goes through the code step, which is always safe. `warn`: say that the last change may not have been saved
 * and a new code is needed (from the moment it was lost, not only in the code step). `next`: where "Change" leads.
 */
export function afterLostChange(
  status: Pick<PinStatus, "confirmed">,
  statusAt: number,
  lostAt: number | null,
): { warn: boolean; next: "code" | "choose" } {
  const fresh = lostAt === null || statusAt > lostAt;
  const codeNeeded = status.confirmed === false || !fresh;
  return { warn: lostAt !== null && codeNeeded, next: codeNeeded ? "code" : "choose" };
}
