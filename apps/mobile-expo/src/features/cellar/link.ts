import {
  isAbout,
  WINE_TYPES,
  type CellarItem,
  type FavouriteKind,
  type WineType,
} from "@cellr/domain";
import { START, visibleItems, type ListChoice, type SearchIndex } from "./list";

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

/**
 * The way to a favourite's bottles, or null when the list it opens would not have one: tried with the Cellar's own
 * search, and a wine that is finished does not count.
 */
export function linkTo(
  { items, index }: { items: readonly CellarItem[]; index: SearchIndex },
  favourite: FavouriteKind,
  key: string,
  among: WineType | null,
): CellarLink | null {
  const link = linkOf(favourite, key, among);
  const choice = choiceOfLink(link);
  if (!choice) return null;
  return visibleItems(items, index, choice).some((i) => i.count > 0 && isAbout(favourite, key, i))
    ? link
    : null;
}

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
