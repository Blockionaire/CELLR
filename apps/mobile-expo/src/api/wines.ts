import {
  SetFavoriteSchema,
  UpdateWineSchema,
  type UpdateWine,
  type WineDetail,
} from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * The writes on a wine, through the web's /api/v1 routes. Both state the whole new value, so sending one again
 * (after an answer that was lost) changes nothing more: the API offers no key for them and needs none. Each body is
 * checked with the domain's own schema before it is sent, as the server will check it.
 */

const at = (id: string) => encodeURIComponent(id);

/** `PUT /wines/:id/favorite { favorite }`: stars or un-stars the wine, for the signed-in person only. */
export const setFavorite = async (
  api: ApiClient,
  wineId: string,
  favorite: boolean,
): Promise<{ wineId: string; favorite: boolean }> =>
  api.put(`/wines/${at(wineId)}/favorite`, SetFavoriteSchema.parse({ favorite }));

/**
 * `PATCH /wines/:id { name?, region?, countryCode?, appellation? }`: corrects a wine the household added itself. A
 * wine of the shared catalogue is refused (403), with the server's own sentence.
 */
export const updateWine = async (
  api: ApiClient,
  wineId: string,
  patch: UpdateWine,
): Promise<WineDetail> =>
  api.patch<WineDetail>(`/wines/${at(wineId)}`, UpdateWineSchema.parse(patch));
