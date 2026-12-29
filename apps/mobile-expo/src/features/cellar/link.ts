import {
  isAbout,
  WINE_TYPES,
  type CellarItem,
  type FavouriteKind,
  type WineType,
} from "@cellr/domain";
import { START, type ListChoice } from "./list";

/**
 * THE WAY FROM A FAVOURITE TO ITS WINES IN THE CELLAR: the taste profile (features/taste) opens the Cellar tab with a
 * search or a kind of wine in the address, and the list begins with that (cellar-screen.tsx).
 */
export interface CellarLink {
  find?: string;
  kind?: WineType;
}

/** What to open for a favourite; `among` is the kind of wine it is a favourite of, null for all of them. */
export const linkOf = (
  favourite: FavouriteKind,
  key: string,
  among: WineType | null,
): CellarLink =>
  favourite === "style"
    ? { kind: key as WineType }
    : { find: key, ...(among === null ? {} : { kind: among }) };

/** Whether the cellar has a wine this favourite is about. Without one there is nothing to open. */
export const inCellar = (
  items: readonly CellarItem[],
  favourite: FavouriteKind,
  key: string,
  among: WineType | null,
): boolean =>
  items.some((item) => (among === null || item.type === among) && isAbout(favourite, key, item));

/** The list as an address asks for it, or null when it asks nothing. It replaces an earlier search and its filters. */
export function choiceOfLink(asked: {
  find?: string | undefined;
  kind?: string | undefined;
}): ListChoice | null {
  const query = asked.find?.trim() ?? "";
  const kind = WINE_TYPES.find((type) => type === asked.kind);
  if (query === "" && !kind) return null;
  return { ...START, query, filters: { ...START.filters, types: kind ? [kind] : [] } };
}
