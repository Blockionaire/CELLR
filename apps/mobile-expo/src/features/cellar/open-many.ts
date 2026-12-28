import type { BottleActionResult, BottleView, TastingView } from "@cellr/domain";
import { ApiError } from "../../api/client";
import type { Place } from "../../api/cellar";
import type { TastingRef } from "../../api/tastings";
import type { WriteState } from "../../api/write-runner";

export interface Opened {
  bottleId: string;
  /** Where it was, for Undo. */
  previous: Place;
  /** Bottles of this vintage left in the cellar after this open. */
  remaining: number;
  /** The first try had gone through; this one only confirmed it. */
  repeated: boolean;
  /** The rating this open saved with it: its Undo takes back exactly that one, never an older or a changed one. */
  rating?: TastingRef;
}

/** What the page says once the sheet is done, besides the bottles themselves. */
export interface OpenedSaid {
  /** The stars or the note were saved with the first bottle. */
  rated: boolean;
  /** They were asked for but could not be saved, and the sheet is gone: said, so they are not thought kept. */
  ratingLost: boolean;
  /** Their answer was lost, also when sent once more: they may have been saved, without an Undo of their own. */
  ratingUnsure: boolean;
  /** Each bottle opened had a rating of the person's already: that one was kept, and the new one not saved. */
  ratedBefore: boolean;
  /** Bottles that had left the cellar meanwhile (opened elsewhere, taken out): skipped, not opened. */
  refused: number;
}

export const NOTHING_MORE: OpenedSaid = {
  rated: false,
  ratingLost: false,
  ratingUnsure: false,
  ratedBefore: false,
  refused: 0,
};

/**
 * A refusal that trying again cannot change: the bottle was opened on another phone or has left the cellar
 * (`CONFLICT`), or it is not there at all (`NOT_FOUND`). Not after an attempt that may have gone through: then a
 * refusal may be the first try's own success, which `settledOpen` reads.
 */
export const refusedForGood = (outcome: WriteState<unknown>): boolean =>
  outcome.status === "failed" &&
  !outcome.uncertain &&
  outcome.error instanceof ApiError &&
  (outcome.error.code === "CONFLICT" || outcome.error.code === "NOT_FOUND");

type Spot = Pick<BottleView, "id" | "locationId" | "row" | "col">;

/**
 * OPENS THE BOTTLES ASKED FOR, ONE REQUEST EACH, in order. One opened already (in `opened`) or refused for good (in
 * `refused`) is not sent again, so a retry goes on where the last run stopped, with the same bottles. A bottle
 * refused for good is skipped and the rest go on (one asked for alone keeps its refusal on the sheet, as before);
 * any other failure stops the run there, to be tried again. `left`: the bottles of this vintage outside the run.
 */
export async function openEach<B extends Spot>({
  these,
  opened,
  refused,
  left,
  open,
}: {
  these: readonly B[];
  opened: readonly Opened[];
  refused: readonly string[];
  left: number;
  /** The page's write for one bottle: what it came to (idle again when it was dropped, a session gone). */
  open: (bottle: B) => Promise<WriteState<BottleActionResult | true>>;
}): Promise<{ opened: Opened[]; refused: string[]; stopped: boolean }> {
  const done = [...opened];
  const out = [...refused];
  const handled = (id: string) => done.some((o) => o.bottleId === id) || out.includes(id);
  const end = (stopped: boolean) => {
    // still in the cellar after this: those outside the run and those of the run not yet opened
    const remaining = left + these.filter((b) => !handled(b.id)).length;
    return { opened: done.map((o) => ({ ...o, remaining })), refused: out, stopped };
  };
  for (const bottle of these) {
    if (handled(bottle.id)) continue;
    const outcome = await open(bottle);
    if (outcome.status === "done") {
      done.push({
        bottleId: bottle.id,
        previous:
          outcome.result === true
            ? { locationId: bottle.locationId, row: bottle.row, col: bottle.col }
            : outcome.result.previous,
        remaining: 0,
        repeated: outcome.repeated,
      });
      continue;
    }
    if (these.length > 1 && refusedForGood(outcome)) {
      out.push(bottle.id);
      continue;
    }
    return end(true);
  }
  return end(false);
}

/**
 * Which opened bottle the stars and the note go with: the first that has no rating of the person's yet, so that
 * saving never replaces an older one (which an Undo could not give back). Null when every one has.
 */
export function ratingTarget(
  opened: readonly Opened[],
  tastings: readonly Pick<TastingView, "bottleId" | "mine">[],
): string | null {
  return (
    opened.find((o) => !tastings.some((t) => t.mine && t.bottleId === o.bottleId))?.bottleId ?? null
  );
}
