import { ERROR_MESSAGES, knownMessage, type ErrorCode, type KnownKey } from "@cellr/domain";
import { ApiError } from "../../api/client";

/**
 * What a failed call says to the person, the web's way (apps/web/src/lib/api.ts, `errorMessage`): no connection is
 * "errors.network"; a sentence of the server that the domain knows is shown in the person's language
 * (`errors.known.*`); another sentence of the server's own is shown as it came; else the code's general sentence.
 * Plain data, so the screens only translate it.
 */
export type ErrorText = { key: "network" | ErrorCode | `known.${KnownKey}` } | { text: string };

export function errorText(error: unknown): ErrorText {
  if (!(error instanceof ApiError)) return { key: "INTERNAL" };
  if (error.code === "NETWORK") return { key: "network" };
  const known = knownMessage(error.serverMessage);
  if (known) return { key: `known.${known}` };
  if (error.serverMessage && error.serverMessage !== ERROR_MESSAGES[error.code])
    return { text: error.serverMessage };
  return { key: error.code };
}

/** A form check that failed on the phone (a zod issue): the sentence the domain knows, else the general one. */
export function checkText(message: string | undefined): ErrorText {
  const known = knownMessage(message);
  return known ? { key: `known.${known}` } : { key: "VALIDATION" };
}

/** Whether a failed WRITE may still have happened on the server: the one write runner's rule, kept at this path. */
export { mayHaveHappened } from "../../api/write-runner";

/** The server's sentence for this error, as the domain knows it, or null. */
export function knownOf(error: unknown): KnownKey | null {
  return error instanceof ApiError ? knownMessage(error.serverMessage) : null;
}
