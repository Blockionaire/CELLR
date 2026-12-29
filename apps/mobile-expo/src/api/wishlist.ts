import {
  AddWishSchema,
  UpdateWishSchema,
  type AddWish,
  type UpdateWish,
  type WishCardView,
  type WishlistItem,
  type WishlistView,
} from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * THE WISHLIST: the wines a household would like to buy, through the web's /api/v1/wishlist routes. What is sent is
 * checked with the domain's own schemas first.
 *
 * No route takes an idempotency key, and none needs one: a wish is one per wine and vintage in a household (a second
 * `POST` is refused, "That wine is already on your wishlist."), a `PATCH` carries only the values that change, and a
 * `DELETE` of a wish that is gone is a 404. What a repeat after a lost answer means is worked out in
 * features/wishlist/writes.ts.
 */

const at = (id: string) => encodeURIComponent(id);

/** `GET /wishlist`: every wish of the household; `ready` is false until the server's database keeps one. */
export const fetchWishlist = (
  api: ApiClient,
  signal?: AbortSignal,
  options?: RequestOptions,
): Promise<WishlistView> =>
  api.get<WishlistView>("/wishlist", signal ? { ...options, signal } : options);

/** `GET /wishlist/:id`: one wish with everything already known about its wine. It only reads: no AI, nothing is spent. */
export const fetchWish = (
  api: ApiClient,
  wishId: string,
  signal?: AbortSignal,
): Promise<WishCardView> =>
  api.get<WishCardView>(`/wishlist/${at(wishId)}`, signal ? { signal } : undefined);

/** `POST /wishlist { wineId, year, note, maxPriceCents }`. */
export const addWish = async (
  api: ApiClient,
  wish: AddWish,
  options?: RequestOptions,
): Promise<WishlistItem> => api.post<WishlistItem>("/wishlist", AddWishSchema.parse(wish), options);

/** `PATCH /wishlist/:id { year, note, maxPriceCents }`. */
export const updateWish = async (
  api: ApiClient,
  wishId: string,
  patch: UpdateWish,
  options?: RequestOptions,
): Promise<WishlistItem> =>
  api.patch<WishlistItem>(`/wishlist/${at(wishId)}`, UpdateWishSchema.parse(patch), options);

/** `DELETE /wishlist/:id`. */
export const removeWish = (
  api: ApiClient,
  wishId: string,
  options?: RequestOptions,
): Promise<unknown> => api.delete<unknown>(`/wishlist/${at(wishId)}`, options);
