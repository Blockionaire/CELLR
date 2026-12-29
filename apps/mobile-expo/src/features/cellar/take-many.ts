import type { BottleView, HistoryItem } from "@cellr/domain";
import type { Place } from "../../api/cellar";
import { ApiError } from "../../api/client";
import { mayHaveHappened, sessionGone } from "../../api/write-runner";
import type { Taken } from "./take-out";

/**
 * SEVERAL BOTTLES OUT OF THE CELLAR TOGETHER, for one reason (many-bottles.tsx). The server takes out one at a time, so
 * each is the same request a single one gets (take-out.ts), one after the other, and what became of each is kept.
 */
export interface TakenMany {
  /** Out for the chosen reason, with where each was, for Undo. */
  out: { bottleId: string; previous: Place }[];
  /** They had left the cellar some other way, as History says it, or it is not known how: nothing was changed. */
  elsewhere: { bottleId: string; was: HistoryItem["status"] | null }[];
  /** What stopped the run; `uncertain`: the bottle it stopped at may be out. */
  stopped: { bottleId: string; error: unknown; uncertain: boolean } | null;
}

export const NONE_TAKEN: TakenMany = { out: [], elsewhere: [], stopped: null };

/** How many are not dealt with yet. */
export const leftToTake = (these: readonly { id: string }[], run: TakenMany): number =>
  these.length - run.out.length - run.elsewhere.length;

/** The chosen ones a run is not about: they wait while one from before, whose answer was lost, is settled first. */
export const notAskedYet = <B extends { id: string }>(
  chosen: readonly B[],
  these: readonly { id: string }[],
): B[] => chosen.filter((b) => !these.some((x) => x.id === b.id));

/**
 * What stays of a run when its sheet is closed: the bottle whose answer was lost, for the same reason, as after a single
 * try (`heldTakeOut`). Only trying that one again says whether it is out, with its Undo. The bottles that were not tried
 * are simply still in the cellar; the ones that are out have their Undo on the page.
 */
export function heldTaking<B extends { id: string }>(
  these: readonly B[],
  { stopped }: TakenMany,
): { these: readonly B[]; run: TakenMany } | null {
  if (!stopped?.uncertain) return null;
  return {
    these: these.filter((b) => b.id === stopped.bottleId),
    run: { ...NONE_TAKEN, stopped },
  };
}

/**
 * Goes on with `run`: a bottle that is out, or had left, is not sent again. One the server says has left is noted and
 * the rest go on. Any other failure stops the run there. After an answer that was lost, trying again first looks in
 * History what became of that very bottle, before anything is sent (`uncertain`).
 */
export async function takeEach<B extends Pick<BottleView, "id" | "locationId" | "row" | "col">>(
  these: readonly B[],
  run: TakenMany,
  take: (bottle: B, uncertain: boolean) => Promise<Taken>,
  onStep?: (run: TakenMany) => void,
): Promise<TakenMany> {
  const unsure = run.stopped?.uncertain ? run.stopped.bottleId : null;
  const now: TakenMany = { out: [...run.out], elsewhere: [...run.elsewhere], stopped: null };
  const handled = new Set([...now.out, ...now.elsewhere].map((b) => b.bottleId));
  for (const bottle of these) {
    if (handled.has(bottle.id)) continue;
    const bottleId = bottle.id;
    const uncertain = bottleId === unsure;
    try {
      const taken = await take(bottle, uncertain);
      if (taken.status === "out") now.out.push({ bottleId, previous: taken.previous });
      else now.elsewhere.push({ bottleId, was: taken.was });
    } catch (error) {
      if (sessionGone(error)) throw error;
      const gone =
        error instanceof ApiError && (error.code === "CONFLICT" || error.code === "NOT_FOUND");
      // a refusal after a lost answer, with nothing of it in History, stays open: it is not said to have left
      if (!gone || uncertain)
        return {
          ...now,
          stopped: { bottleId, error, uncertain: uncertain || mayHaveHappened(error) },
        };
      now.elsewhere.push({ bottleId, was: null });
    }
    onStep?.({ ...now, out: [...now.out], elsewhere: [...now.elsewhere] });
  }
  return now;
}
