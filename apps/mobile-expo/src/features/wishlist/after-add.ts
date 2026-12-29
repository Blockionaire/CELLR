import type { AddBottlesResult, WishlistItem } from "@cellr/domain";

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
