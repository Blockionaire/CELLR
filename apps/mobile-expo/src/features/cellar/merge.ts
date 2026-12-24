import type { MergeWineResult } from "@cellr/domain";
import { fetchWines } from "../../api/catalog";
import { ApiError, type ApiClient } from "../../api/client";
import { mergeWine } from "../../api/wines";
import { mayHaveHappened, sessionGone, unsettled, type WriteState } from "../../api/write-runner";

/**
 * "THIS WINE IS IN HERE TWICE": one wine folded into another, for good. The server has no key for it, and the wine is
 * gone afterwards, so a second try after a lost answer is told "We couldn't find that wine." That sentence alone does
 * not say which of the two is gone, so the household's wines are read. This one gone and the other still there: the
 * first try went through (`already`). This one still there: it did not, since a merge takes this wine away, and it
 * cannot any more, because the other one is gone (someone else merged or removed it). That is a definite refusal
 * (`refused`), after which another wine can be chosen. Anything else stays the open question it is.
 */
export type MergeOutcome =
  | { kind: "merged"; result: MergeWineResult }
  | { kind: "already" }
  | { kind: "refused"; error: ApiError };

/** Why it was definitely not merged, or null: nothing was tried, it is done, or it may still have gone through. */
export function mergeRefusal(state: WriteState<MergeOutcome>): unknown {
  if (state.status === "failed") return state.uncertain ? null : state.error;
  return state.status === "done" && state.result.kind === "refused" ? state.result.error : null;
}

/** Whether the chosen wine is held: a merge that is on its way, may have gone through, or did. */
export const mergeHeld = (state: WriteState<MergeOutcome>): boolean =>
  unsettled(state) || (state.status === "done" && state.result.kind !== "refused");

export interface Merger {
  /** Throws what failed. The same `intoWineId` must be used again after an uncertain try (the sheet holds it). */
  merge(intoWineId: string): Promise<MergeOutcome>;
}

export function createMerger(api: ApiClient, wineId: string, year: number | null): Merger {
  let maybe = false;
  return {
    async merge(intoWineId) {
      try {
        return { kind: "merged", result: await mergeWine(api, wineId, intoWineId, year) };
      } catch (error) {
        if (maybe && error instanceof ApiError && error.code === "NOT_FOUND") {
          const wines = await fetchWines(api);
          if (wines.some((w) => w.id === wineId)) {
            maybe = false;
            return { kind: "refused", error };
          }
          if (wines.some((w) => w.id === intoWineId)) return { kind: "already" };
        }
        if (!sessionGone(error) && mayHaveHappened(error)) maybe = true;
        throw error;
      }
    },
  };
}
