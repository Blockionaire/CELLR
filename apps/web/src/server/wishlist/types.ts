import "server-only";
import type { AddWish, UpdateWish, WishlistItem } from "@cellr/domain";

/** A wish as it is kept: who added it by their id, which stays on the server. */
export type WishRow = Omit<WishlistItem, "inCellar" | "addedBy"> & { addedById: string | null };

/** What the wine of a wish says itself, and the vintages of it that are known. */
export interface WishedWineRow {
  countryCode: string | null;
  appellation: string | null;
  grapes: string[];
  vintages: Array<{ id: string; year: number | null }>;
}

export interface WishlistRepository {
  /** Null = the wishlist has not been switched on in the database yet. */
  list(householdId: string): Promise<WishRow[] | null>;
  /** One wish of this very household; null when it is not there, or is another household's. */
  get(householdId: string, id: string): Promise<WishRow | null>;
  /** The wine of a wish; null when the person may not see it. */
  wine(wineId: string): Promise<WishedWineRow | null>;
  /** CONFLICT when that wine (and vintage) is already on the list; throws a plain message when not switched on. */
  insert(householdId: string, input: AddWish): Promise<WishRow>;
  update(id: string, patch: UpdateWish): Promise<WishRow | null>;
  remove(id: string): Promise<boolean>;
}
