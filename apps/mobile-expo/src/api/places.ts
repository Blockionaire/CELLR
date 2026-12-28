import type {
  BottleActionResult,
  CreateStorage,
  StorageUnitView,
  UpdateStorage,
} from "@cellr/domain";
import { landed, type Spot } from "./bottles";
import type { ApiClient, RequestOptions } from "./client";

/**
 * THE PLACES (WP6): a household's wine fridges, racks and cabinets, through the same /api/v1 routes the web's
 * "Places" uses, with the bearer token. The places and what sits in each spot are read with `GET /racks`
 * (api/bottles.ts `fetchRacks`, key `racksKey`): one answer for the list, the map and the picker, so that they never
 * disagree. Never a Smart Cellar write (`/smart-cellar/*`, the Rack Builder, Shared Racks): they are gated server
 * features and answer 404 or 403 unless their flags allow them. What a place is built as on the website (its template,
 * zones and look) is read, where it is open, with api/smart-places.ts.
 *
 * None of these writes carries a key, and none is resent by this client: the person retries (README, "Places").
 * - `POST /storage` makes a place. Names are unique in a household, so a retry after a lost answer is refused
 *   ("You already have a place with that name.") rather than making a second one.
 * - `PATCH /storage/:id` renames it, changes its kind or its size: the same change twice is the same place. A size
 *   that would leave a bottle without its spot is refused (409); no bottle is ever moved or taken out by it.
 * - `DELETE /storage/:id` deletes an empty place, owner only. A place that still holds bottles is refused (409).
 * - `PATCH /bottles/:id { action: "move" }` puts a bottle on a spot, or takes it off its spot; the same move twice
 *   is answered as it is. With `from: "unplaced"` it is refused (409) when the bottle was given a place meanwhile; a
 *   server from before that reads past it. `{ action: "swap" }` trades the spots of two placed bottles, both at once: the same swap twice
 *   is refused (409), because the two are no longer where they were seen.
 */

export { fetchRacks } from "./bottles";

/** `POST /api/v1/storage`: a new place, `{ label, kind, rows, cols }` (`CreateStorageSchema`). */
export const createPlace = (
  api: ApiClient,
  place: CreateStorage,
  options?: RequestOptions,
): Promise<StorageUnitView> => api.post<StorageUnitView>("/storage", place, options);

/**
 * `PATCH /api/v1/storage/:id` (`UpdateStorageSchema`): only what changes, as the web's "Manage place" sends it (no
 * `If-Match`: that is the Rack Builder's).
 */
export const updatePlace = (
  api: ApiClient,
  placeId: string,
  patch: UpdateStorage,
  options?: RequestOptions,
): Promise<StorageUnitView> =>
  api.patch<StorageUnitView>(`/storage/${encodeURIComponent(placeId)}`, patch, options);

/** `DELETE /api/v1/storage/:id`: an empty place, by the household's owner. Answers nothing. */
export const deletePlace = (
  api: ApiClient,
  placeId: string,
  options?: RequestOptions,
): Promise<void> => api.delete<void>(`/storage/${encodeURIComponent(placeId)}`, options);

/** Where a bottle goes when it is taken off its spot: no place, as a bottle that was never placed. */
export const NO_PLACE = { locationId: null, row: null, col: null } as const;
export type NoPlace = typeof NO_PLACE;

/**
 * `PATCH /api/v1/bottles/:id { action: "move", to }`: to a free spot, or off its spot (`NO_PLACE`). The plain
 * placement every household has, as the scanner's `moveBottle` (api/bottles.ts), which takes only a spot.
 */
export const moveBottleTo = (
  api: ApiClient,
  bottleId: string,
  to: Spot | NoPlace,
  options?: RequestOptions,
): Promise<BottleActionResult> =>
  api
    .patch<BottleActionResult>(
      `/bottles/${encodeURIComponent(bottleId)}`,
      { action: "move", to: { locationId: to.locationId, row: to.row, col: to.col } },
      options,
    )
    .then(landed);

/**
 * The same move for a bottle that was seen without a place: when someone in the household gave it one meanwhile, it stays
 * there and the server refuses (409, "moved by someone else"). Sent again after a lost answer it is answered as it is.
 */
export const placeUnplaced = (
  api: ApiClient,
  bottleId: string,
  to: Spot,
  options?: RequestOptions,
): Promise<BottleActionResult> =>
  api
    .patch<BottleActionResult>(
      `/bottles/${encodeURIComponent(bottleId)}`,
      {
        action: "move",
        to: { locationId: to.locationId, row: to.row, col: to.col },
        from: "unplaced",
      },
      options,
    )
    .then(landed);

/**
 * `PATCH /api/v1/bottles/:id { action: "swap", with, expected }`: two placed bottles trade spots in one step on the
 * server, as the web's racks do. `spot` is where each was seen: when either has moved since, nothing changes (409).
 */
export const swapBottles = (
  api: ApiClient,
  bottle: { bottleId: string; spot: Spot },
  other: { bottleId: string; spot: Spot },
  options?: RequestOptions,
): Promise<BottleActionResult> =>
  api.patch<BottleActionResult>(
    `/bottles/${encodeURIComponent(bottle.bottleId)}`,
    {
      action: "swap",
      with: other.bottleId,
      expected: { self: bottle.spot, other: other.spot },
    },
    options,
  );
