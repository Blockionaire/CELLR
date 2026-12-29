import type { WishlistItem } from "@cellr/domain";
import { ApiError } from "../../api/client";
import type { WriteState } from "../../api/write-runner";

/** WHICH PAGE A WISH'S CARD IS, apart from React Native, so that it runs under Node (wish-page.test.ts). */
export type WishPage =
  /** Just taken off the list here, with Undo. */
  | "removed"
  /** No longer on the list, and not by this page. */
  | "gone"
  | "card"
  | "failed"
  | "loading";

/**
 * Taking a wish off refreshes the list and this very card before the removal counts as done, so the card hears "not
 * found" of its own removal first. That is no news: until "removed" is there the card stays. The same after a removal
 * whose answer was lost: it may well have happened, and trying again leads to "removed" with its Undo.
 */
export function wishPage({
  removed,
  removal,
  error,
  hasCard,
}: {
  removed: boolean;
  removal: WriteState<"removed">;
  /** Why the card could not be read, or null. */
  error: unknown;
  /** Whether there is a wine to show, from its own answer or from the list. */
  hasCard: boolean;
}): WishPage {
  if (removed) return "removed";
  const ours =
    removal.status === "pending" ||
    removal.status === "done" ||
    (removal.status === "failed" && removal.uncertain);
  const notFound = error instanceof ApiError && error.code === "NOT_FOUND";
  if (notFound && !ours) return "gone";
  if (hasCard) return "card";
  return error && !notFound ? "failed" : "loading";
}

/** Back to where the wish was opened, or to the list when this is the first page there is. */
export function leaveWish(router: {
  canGoBack: () => boolean;
  back: () => void;
  replace: (to: "/wishlist") => void;
}): void {
  if (router.canGoBack()) router.back();
  else router.replace("/wishlist");
}

/** The other wishes for the same wine: "any vintage" beside a year, or another year. */
export const otherWishes = (
  items: readonly WishlistItem[] | undefined,
  wish: WishlistItem,
): WishlistItem[] => (items ?? []).filter((i) => i.wineId === wish.wineId && i.id !== wish.id);
