import type {
  BottleActionResult,
  BottleExtras,
  BottleExtrasView,
  CellarView,
  ImageSide,
  SaveTasting,
  TastingView,
  UpdatePurchase,
  UpdateWine,
  VintageDetail,
  VintageInsightView,
  WineDetail,
} from "@cellr/domain";
import type { QueryClient } from "@tanstack/react-query";
import {
  fetchHistory,
  openBottle,
  removeBottle,
  restoreBottle,
  type Place,
} from "../../api/cellar";
import type { ApiClient } from "../../api/client";
import { saveExtras, updatePurchase } from "../../api/extras";
import { saveMyValue } from "../../api/insight";
import { removePhoto } from "../../api/photos";
import { refreshAfterChange } from "../../api/query-cache";
import { deleteTasting, saveTasting, type TastingRef } from "../../api/tastings";
import { setFavorite, updateWine } from "../../api/wines";
import { knownOf } from "./errors";
import { lookForOut, takeOut, type OutReason, type TakeOutBottle, type Taken } from "./take-out";

/**
 * THE CELLAR'S WRITES, each followed by `refreshAfterChange` (api/query-cache.ts): the list, the wine, History, Home
 * and the places are fetched again, so every screen shows what the server now holds. Only within the session that
 * made the write: an answer that comes after the session changed hands refreshes nothing (and the API client has
 * already refused it, `SignedOutError`).
 *
 * Which writes may be sent again, and why (the API's own idempotency, nothing invented on the phone):
 * - open says which state it expects (`in_cellar`), so a repeat cannot open a second bottle: after a lost answer it
 *   gets a refusal that `settledOpen` reads as "done already";
 * - taking a bottle out expects `in_cellar` too, but its refusal can mean two things: after a lost answer History is
 *   read before anything is sent again (take-out.ts);
 * - restore of a bottle that is back in the cellar already answers it as it is ("a second Undo is harmless");
 * - a tasting note is a `PUT` (it replaces the person's own) or a `DELETE`; a favourite is a `PUT` of the new
 *   value; an edit is a `PATCH` of the new values: sending any of them twice leaves the same result. So are what was
 *   paid (`PATCH`), what is known about a bottle (`PUT`) and taking a label photo off (`DELETE`).
 *
 * Two writes have rules of their own and are not here: a new label photo (photo.ts) and a merge (merge.ts).
 */
export interface CellarWrites {
  /** `quiet`: no refresh after it, for several in a row that refresh once at the end. */
  open(bottleId: string, quiet?: boolean): Promise<BottleActionResult>;
  /**
   * Out of the cellar without being opened. `uncertain`: an earlier try may have gone through, so it looks first.
   * `quiet`: as for `open`.
   */
  takeOut(
    bottle: TakeOutBottle,
    reason: OutReason,
    uncertain: boolean,
    quiet?: boolean,
  ): Promise<Taken>;
  /** What became of a bottle whose taking out was not heard of, from History; null: it is still in the cellar. */
  lookForOut(bottle: TakeOutBottle, reason: OutReason): Promise<Taken | null>;
  /** Undo of an open or of taking out, or "put back" from History: back in the cellar, in `to` when it is still free. */
  restore(bottleId: string, to?: Place): Promise<BottleActionResult>;
  saveTasting(bottleId: string, tasting: SaveTasting): Promise<TastingView>;
  /** With `only`, just the answer that was saved then (tastings.ts). */
  deleteTasting(bottleId: string, only?: TastingRef): Promise<{ deleted: boolean }>;
  /** The household's own value of one bottle; null goes back to the estimate. A `PUT`: twice is the same. */
  saveMyValue(vintageId: string, cents: number | null): Promise<VintageInsightView>;
  setFavorite(wineId: string, favorite: boolean): Promise<{ wineId: string; favorite: boolean }>;
  updateWine(wineId: string, patch: UpdateWine): Promise<WineDetail>;
  /** What was paid, for every bottle of this vintage in the cellar. */
  updatePurchase(vintageId: string, patch: UpdatePurchase): Promise<{ updated: number }>;
  /** Bought or a gift, and what this bottle is kept for: Home's reminders change with it. */
  saveExtras(bottleId: string, extras: BottleExtras): Promise<BottleExtrasView>;
  removePhoto(vintageId: string, side: ImageSide): Promise<void>;
  /** Everything a bottle change makes out of date, fetched again (after a write whose outcome is unknown). */
  refresh(): Promise<void>;
}

export function createCellarWrites(deps: {
  api: ApiClient;
  queryClient: QueryClient;
  userId: string;
}): CellarWrites {
  const { api, queryClient, userId } = deps;
  const refresh = (known?: () => void) => refreshAfterChange(queryClient, userId, known);

  /** A heart the server has, on every page that shows it: a refresh that fails must not bring the old one back. */
  function keepHeart(heart: { wineId: string; favorite: boolean }) {
    const { wineId, favorite } = heart;
    queryClient.setQueriesData<CellarView>(
      { queryKey: ["cellar", userId] },
      (cellar) =>
        cellar && {
          ...cellar,
          items: cellar.items.map((item) =>
            item.wineId === wineId && item.favorite !== favorite ? { ...item, favorite } : item,
          ),
        },
    );
    queryClient.setQueriesData<VintageDetail>(
      // the page itself: what else is known of the wine lies deeper under its key (api/keys.ts)
      { queryKey: ["wine", userId], predicate: (query) => query.queryKey.length === 4 },
      (page) => (page?.wine.id === wineId ? { ...page, wine: { ...page.wine, favorite } } : page),
    );
  }

  /**
   * The write, then the refresh, both within the session generation the write started in. A refresh that fails is
   * not the write failing (api/write-runner.ts, rule 5): the write went through, and saying otherwise would have the
   * person try again a write that is done. `keep` puts what the answer said in the cache first.
   */
  async function changed<T>(write: () => Promise<T>, keep?: (result: T) => void): Promise<T> {
    const generation = api.generation();
    const result = await write();
    if (api.generation() === generation)
      await refresh(keep && (() => keep(result))).catch(() => undefined);
    return result;
  }

  return {
    open: (bottleId, quiet = false) =>
      quiet ? openBottle(api, bottleId) : changed(() => openBottle(api, bottleId)),
    takeOut: (bottle, reason, uncertain, quiet = false) => {
      const send = () =>
        takeOut(
          { remove: (id, why) => removeBottle(api, id, why), history: () => fetchHistory(api) },
          bottle,
          reason,
          uncertain,
        );
      return quiet ? send() : changed(send);
    },
    lookForOut: (bottle, reason) =>
      lookForOut({ history: () => fetchHistory(api) }, bottle, reason),
    restore: (bottleId, to) => changed(() => restoreBottle(api, bottleId, to)),
    saveTasting: (bottleId, tasting) => changed(() => saveTasting(api, bottleId, tasting)),
    deleteTasting: (bottleId, only) => changed(() => deleteTasting(api, bottleId, only)),
    saveMyValue: (vintageId, cents) => changed(() => saveMyValue(api, vintageId, cents)),
    setFavorite: (wineId, favorite) => changed(() => setFavorite(api, wineId, favorite), keepHeart),
    updateWine: async (wineId, patch) => {
      const generation = api.generation();
      try {
        return await changed(() => updateWine(api, wineId, patch));
      } catch (error) {
        // the producer is saved and the rest of the edit is not: the pages show it, with the profile and prices gone
        if (knownOf(error) === "makerSaved" && api.generation() === generation)
          await refresh().catch(() => undefined);
        throw error;
      }
    },
    updatePurchase: (vintageId, patch) => changed(() => updatePurchase(api, vintageId, patch)),
    saveExtras: (bottleId, extras) => changed(() => saveExtras(api, bottleId, extras)),
    removePhoto: (vintageId, side) => changed(() => removePhoto(api, vintageId, side)),
    refresh: async () => {
      await refresh();
    },
  };
}

/**
 * The bottles "Open it" opens when more than one is asked for: the chosen one first, then the rest in the list's own
 * order, the easiest to reach first, never more than there are.
 */
export function bottlesToOpen<T extends { id: string }>(
  bottles: readonly T[],
  first: T,
  count: number,
): T[] {
  return [first, ...bottles.filter((b) => b.id !== first.id)].slice(0, Math.max(1, count));
}

/** After an uncertain open: "That bottle has already been opened." means the first try went through. */
export const settledOpen = (error: unknown): true | undefined =>
  knownOf(error) === "alreadyOpened" ? true : undefined;

/**
 * Which bottle "Open it" is for: the one an uncertain attempt was made for (`held`), whatever the list says now;
 * else the chosen one; else the first, the easiest to reach.
 */
export function bottleToOpen<T extends { id: string }>(
  bottles: readonly T[],
  chosen: string | null,
  held: T | null,
): T | null {
  return held ?? bottles.find((b) => b.id === chosen) ?? bottles[0] ?? null;
}
