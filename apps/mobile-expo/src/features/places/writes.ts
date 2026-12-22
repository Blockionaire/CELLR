import { knownMessage } from "@cellr/domain";
import { ApiError } from "../../api/client";
import { SessionEndedError, SignedOutError } from "../../auth/tokens";

/**
 * HOW THE PLACES WRITE (WP6). Every write goes through one runner per screen:
 *
 * 1. One at a time. A second tap while a write is on its way is refused, not queued: nothing is sent twice by
 *    accident.
 * 2. Never resent by the app. A failed write is shown; the person decides to try again, with the same request.
 * 3. After a write that went through, `refresh` (refreshAfterChange in api/query-cache.ts) fetches every answer a
 *    bottle or a place changing makes out of date: the places, the cellar, Home.
 * 4. A write belongs to the person and household it started for. When its answer comes after they changed (a
 *    sign-out, a session that ended, another household), it is dropped: no message, no navigation, nothing shown
 *    of the person before. The API client already refuses such an answer (SignedOutError); `current()` covers the
 *    screen that went away.
 */

export type WriteResult<R> =
  | { status: "done"; value: R }
  | { status: "failed"; error: unknown; uncertain: boolean }
  /** Another write of this screen was still on its way: this one was not sent. */
  | { status: "refused" }
  /** The person, session or household it was for is gone: nothing is shown. */
  | { status: "dropped" };

export interface WriteRunner {
  run<R>(write: () => Promise<R>): Promise<WriteResult<R>>;
  busy(): boolean;
}

/**
 * Whether a failed write may have gone through: no answer, a cut-off answer, or a server error. A refusal with a
 * reason (409, 403, 404, 422, 429) is certain: nothing changed.
 */
export function mayHaveHappened(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "NETWORK" || error.code === "INTERNAL");
}

/** The session ended or changed hands while the write was on its way (api/client.ts, auth/tokens.ts). */
export const sessionGone = (error: unknown): boolean =>
  error instanceof SignedOutError || error instanceof SessionEndedError;

export function createWriteRunner(options: {
  refresh: () => Promise<void>;
  /** Whether the screen, person and household the runner was made for are still the ones on screen. */
  current: () => boolean;
}): WriteRunner {
  let running = false;
  return {
    busy: () => running,
    async run<R>(write: () => Promise<R>): Promise<WriteResult<R>> {
      if (running) return { status: "refused" };
      running = true;
      try {
        let value: R;
        try {
          value = await write();
        } catch (error) {
          if (sessionGone(error) || !options.current()) return { status: "dropped" };
          return { status: "failed", error, uncertain: mayHaveHappened(error) };
        }
        // The write went through. A refresh that fails is not the write failing: the answers stay marked as old,
        // and the screen's own query shows its error.
        await options.refresh().catch(() => undefined);
        return options.current() ? { status: "done", value } : { status: "dropped" };
      } finally {
        running = false;
      }
    },
  };
}

// ---- What a failure means, per write -----------------------------------------------------------------------------

const knownOf = (error: unknown) =>
  error instanceof ApiError ? knownMessage(error.serverMessage) : null;

/**
 * A move that failed:
 * - `reload`: certain, and the map is out of date: the spot was taken meanwhile (409), the bottle or the place is
 *   gone (404, or 409 "no longer in the cellar"). The places are fetched again and the reason shown.
 * - `uncertain`: it may have gone through. Tapping the same spot again is harmless: the server answers a bottle
 *   already there as it is.
 * - `refused`: certain, nothing changed, for another reason (shown as the server words it).
 */
export function moveFailure(error: unknown): "reload" | "uncertain" | "refused" {
  if (mayHaveHappened(error)) return "uncertain";
  if (error instanceof ApiError && (error.code === "CONFLICT" || error.code === "NOT_FOUND"))
    return "reload";
  return "refused";
}

/** Whether the spot was taken by another bottle meanwhile (the server's 409 for a move). */
export const spotTakenMeanwhile = (error: unknown): boolean => knownOf(error) === "spotTaken";

/**
 * A create that failed with "You already have a place with that name." after an attempt that may have gone
 * through: that place is most likely the first attempt's. Names are unique in a household, so the retry could not
 * make a second one. The screen reloads the places and opens the one with that name.
 */
export const createdAfterAll = (error: unknown, earlierMayHaveHappened: boolean): boolean =>
  earlierMayHaveHappened && knownOf(error) === "placeExists";

/** A delete answered "We couldn't find that place.": it is gone, whoever deleted it. Shown as deleted. */
export const alreadyDeleted = (error: unknown): boolean =>
  error instanceof ApiError && error.code === "NOT_FOUND";
