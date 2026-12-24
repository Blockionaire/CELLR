import { knownMessage, type RackUnit, type UpdateStorage } from "@cellr/domain";
import { ApiError } from "../../api/client";
import { createWrite, mayHaveHappened } from "../../api/write-runner";
import { wontFit } from "./model";

/**
 * HOW THE PLACES WRITE (WP6). Every write goes through one runner per screen: the app's one write runner
 * (api/write-runner.ts), in the shape the places' screens and onboarding use.
 *
 * 1. One at a time. A second tap while a write is on its way is refused, not queued: nothing is sent twice by
 *    accident.
 * 2. Never resent by the app. A failed write is shown; the person decides to try again, with the same request.
 *    `uncertain` says whether this attempt may have gone through; the screen keeps it once one did, until a write
 *    succeeds (usePlaceWrite, hooks.ts).
 * 3. After a write that went through, `refresh` (refreshAfterChange in api/query-cache.ts) fetches every answer a
 *    bottle or a place changing makes out of date: the places, the cellar, Home. A refresh that fails is not the
 *    write failing.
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

/** Defined here first; the one write runner owns them now, and this path keeps working. */
export { mayHaveHappened, sessionGone } from "../../api/write-runner";

export function createWriteRunner(options: {
  refresh: () => Promise<void>;
  /** Whether the screen, person and household the runner was made for are still the ones on screen. */
  current: () => boolean;
}): WriteRunner {
  const write = createWrite<unknown>({ refresh: options.refresh, current: options.current });
  return {
    busy: write.busy,
    async run<R>(send: () => Promise<R>): Promise<WriteResult<R>> {
      if (write.busy()) return { status: "refused" };
      const outcome = await write.run(send);
      if (outcome.status === "dropped") return outcome;
      if (outcome.status === "failed")
        return {
          status: "failed",
          error: outcome.error,
          uncertain: mayHaveHappened(outcome.error),
        };
      return { status: "done", value: outcome.result as R };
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

/**
 * Whether a place's change was refused because the phone's picture of it is old: a bottle was put in the part that
 * goes, the place was changed or deleted, or the name was taken meanwhile. Certain, nothing changed: the places are
 * fetched again, so the screen shows why.
 */
export const placeIsStale = (error: unknown): boolean => moveFailure(error) === "reload";

/**
 * Whether a refused change is explained by the places as they were fetched again: bottles stand in the part that would
 * go, and the screen names them. The refusal itself has nothing to add then, and must not come back once they moved.
 */
export const shownAsBottles = (
  error: unknown,
  patch: UpdateStorage,
  unit: Pick<RackUnit, "rows" | "cols" | "bottles"> | undefined,
): boolean =>
  knownOf(error) === "stillBottlesPart" &&
  unit !== undefined &&
  wontFit(unit, { rows: patch.rows ?? unit.rows, cols: patch.cols ?? unit.cols }).length > 0;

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
