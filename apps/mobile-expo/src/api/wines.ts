import {
  MergeWineSchema,
  SetFavoriteSchema,
  UpdateWineSchema,
  type MergeLosses,
  type MergeWineResult,
  type UpdateWine,
  type WineDetail,
  type WineRatingsData,
  type WineSourcesData,
} from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * A wine itself, through the web's /api/v1 routes: its favourite, its facts, merging it into another, and what is
 * known about its sources and ratings. A favourite and an edit state the whole new value, so sending one again (after
 * an answer that was lost) changes nothing more: the API offers no key for them and needs none. A merge cannot be
 * repeated: the wine is gone after it (features/cellar/merge.ts). Each body is checked with the domain's own schema
 * before it is sent, as the server will check it.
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
 * `PATCH /wines/:id { name?, region?, countryCode?, appellation?, grapes?, producer? }`: corrects a wine the household
 * added itself. A wine of the shared catalogue is refused (403), with the server's own sentence. The producer goes with
 * the one the person saw (`producerWas`), and only for a wine that says `producerEditable`.
 */
export const updateWine = async (
  api: ApiClient,
  wineId: string,
  patch: UpdateWine,
): Promise<WineDetail> =>
  api.patch<WineDetail>(`/wines/${at(wineId)}`, UpdateWineSchema.parse(patch));

/**
 * `POST /wines/:id/merge { intoWineId, year }`: everything kept about this wine moves to the other, and this one
 * disappears. For good. `year` is the vintage on screen: the answer says where that one is now.
 */
export const mergeWine = async (
  api: ApiClient,
  wineId: string,
  intoWineId: string,
  year: number | null,
): Promise<MergeWineResult> =>
  api.post<MergeWineResult>(
    `/wines/${at(wineId)}/merge`,
    MergeWineSchema.parse({ intoWineId, year }),
  );

/** `GET /wines/:id/merge?into=`: what that merge would take away for good. An older server has no such answer (405). */
export const fetchMergeLosses = (
  api: ApiClient,
  wineId: string,
  intoWineId: string,
  signal?: AbortSignal,
): Promise<MergeLosses> =>
  api.get<MergeLosses>(
    `/wines/${at(wineId)}/merge?into=${at(intoWineId)}`,
    signal ? { signal } : undefined,
  );

/** `GET /wines/:id/sources`: which sources may be credited now. 404 while the server does not show them. */
export const fetchSources = (
  api: ApiClient,
  wineId: string,
  signal?: AbortSignal,
): Promise<WineSourcesData> =>
  api.get<WineSourcesData>(`/wines/${at(wineId)}/sources`, signal ? { signal } : undefined);

/** `GET /wines/:id/ratings`: the numbers per vintage. 404 while the server does not show them. */
export const fetchRatings = (
  api: ApiClient,
  wineId: string,
  signal?: AbortSignal,
): Promise<WineRatingsData> =>
  api.get<WineRatingsData>(`/wines/${at(wineId)}/ratings`, signal ? { signal } : undefined);
