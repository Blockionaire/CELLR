import type { MergeWineResult } from "@cellr/domain";
import { fetchWines } from "../../api/catalog";
import { ApiError, type ApiClient } from "../../api/client";
import { mergeWine } from "../../api/wines";
import { mayHaveHappened, sessionGone } from "../../api/write-runner";

/**
 * "THIS WINE IS IN HERE TWICE": one wine folded into another, for good. The server has no key for it, and the wine is
 * gone afterwards, so a second try after a lost answer is told "We couldn't find that wine." That sentence alone does
 * not say which of the two is gone, so the household's wines are read: this one gone and the other still there means the
 * first try went through (`already`). Anything else is the refusal it is.
 */
export type MergeOutcome = { kind: "merged"; result: MergeWineResult } | { kind: "already" };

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
          if (!wines.some((w) => w.id === wineId) && wines.some((w) => w.id === intoWineId))
            return { kind: "already" };
        }
        if (!sessionGone(error) && mayHaveHappened(error)) maybe = true;
        throw error;
      }
    },
  };
}
