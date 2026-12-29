import type { AddBottlesResult, WishlistItem } from "@cellr/domain";
import type { ApiClient } from "../../api/client";
import { mayHaveHappened } from "../../api/write-runner";
import { stillWished, takeOff } from "./writes";

/** WHICH WISHES A PURCHASE MEETS, apart from React Native, so that it runs under Node (after-add.test.ts). */

/** What was saved, as far as a wish asks. */
export type Saved = Pick<AddBottlesResult, "wine" | "year">;

const samePlace = (a: WishlistItem, b: WishlistItem): boolean =>
  a.wineId === b.wineId && a.year === b.year;

/** A wish for any vintage is met by every one; a wish for a year only by that year. */
export const meets = (wish: WishlistItem, { wine, year }: Saved): boolean =>
  wish.wineId === wine.id && (wish.year === null || wish.year === year);

/**
 * The wishes to ask about, `known` first: what was asked stays on the screen, also once it is answered and the list is
 * read again. One question per wine and vintage, so a wish that was put back with Undo (a new wish with the same words)
 * is not asked about again. Gives `known` itself back when there is nothing new.
 */
export function wishesMet(
  known: readonly WishlistItem[],
  items: readonly WishlistItem[] | undefined,
  saved: readonly Saved[],
): readonly WishlistItem[] {
  const next = [...known];
  for (const wish of items ?? [])
    if (saved.some((one) => meets(wish, one)) && !next.some((k) => samePlace(k, wish)))
      next.push(wish);
  return next.length === known.length ? known : next;
}

/** What a question about a wish came to. */
export type WishAnswer = "removed" | "kept";

export interface WishQuestion {
  /** Whether "Take it off" may have gone through without an answer: then "Keep it" has to ask the list. */
  unsure: () => boolean;
  /** For the runner's `run`. */
  take: () => Promise<WishAnswer>;
  keep: () => Promise<WishAnswer>;
}

/**
 * Take a wish off, or keep it. "Kept" is only said of a wish that is there: after a removal whose answer was lost the
 * list decides, and when it cannot be read that is the failure, not "it stays".
 */
export function createWishQuestion(
  api: ApiClient,
  wish: WishlistItem,
  current: () => boolean,
): WishQuestion {
  let unsure = false;
  return {
    unsure: () => unsure,
    async take() {
      try {
        await takeOff(api, wish.id, current);
      } catch (error) {
        if (mayHaveHappened(error)) unsure = true;
        throw error;
      }
      unsure = false;
      return "removed";
    },
    async keep() {
      if (unsure && !(await stillWished(api, wish, current))) {
        unsure = false;
        return "removed";
      }
      unsure = false;
      return "kept";
    },
  };
}

/**
 * The wish a wine's page speaks of: the one for this vintage, or else for any. Another year's is another wish, and does
 * not keep this one from being made.
 */
export const wishFor = (
  items: readonly WishlistItem[] | undefined,
  wine: { wineId: string; year: number | null },
): WishlistItem | null => {
  const same = (items ?? []).filter((i) => i.wineId === wine.wineId);
  return same.find((i) => i.year === wine.year) ?? same.find((i) => i.year === null) ?? null;
};
