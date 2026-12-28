import type {
  BottleActionResult,
  CellarPages,
  CellarView,
  HistoryView,
  Me,
  VintageDetail,
  VintageInsightView,
} from "@cellr/domain";
import { landed } from "./bottles";
import type { ApiClient, RequestOptions } from "./client";

/**
 * The cellar's reads and its bottle actions, on the web's own /api/v1 routes with the bearer token, typed with the
 * API's contract (@cellr/domain). Cache keys are in keys.ts; what to refresh after a write is query-cache.ts's.
 */

const signalOnly = (signal?: AbortSignal): RequestOptions | undefined =>
  signal ? { signal } : undefined;

const at = (id: string) => encodeURIComponent(id);

/** Who am I, my households and which one is active. */
export const fetchMe = (api: ApiClient, signal?: AbortSignal): Promise<Me> =>
  api.get<Me>("/me", signalOnly(signal));

/** What is in the active household's cellar right now (the server decides which household: the profile's). */
export const fetchCellar = (api: ApiClient, signal?: AbortSignal): Promise<CellarView> =>
  api.get<CellarView>("/cellar", signalOnly(signal));

/** `GET /cellar/:vintageId`: one vintage with every bottle of it, where each is, what was opened and said. */
export const fetchVintage = (
  api: ApiClient,
  vintageId: string,
  signal?: AbortSignal,
): Promise<VintageDetail> => api.get<VintageDetail>(`/cellar/${at(vintageId)}`, signalOnly(signal));

/**
 * `GET /cellar/:vintageId/insight`: the profile and value already stored for this vintage. A read only: it never
 * asks the AI (that is `POST`, not used by the app in v1).
 */
export const fetchInsight = (
  api: ApiClient,
  vintageId: string,
  signal?: AbortSignal,
): Promise<VintageInsightView> =>
  api.get<VintageInsightView>(`/cellar/${at(vintageId)}/insight`, signalOnly(signal));

/**
 * `GET /cellar/pages?ids=`: the pages of many wines at once, for the saved copy only (offline/filler.ts): what the three
 * reads of a wine answer, as stored, never an AI call. For that household only: the server refuses it for another one.
 */
export const fetchPages = (
  api: ApiClient,
  vintageIds: readonly string[],
  householdId: string,
  signal: AbortSignal,
): Promise<CellarPages> =>
  api.get<CellarPages>(`/cellar/pages?ids=${vintageIds.map(at).join()}`, {
    signal,
    household: householdId,
    quiet: true,
  });

/** `GET /cellar/history`: bottles that left the cellar (opened, given away, removed), newest first. */
export const fetchHistory = (api: ApiClient, signal?: AbortSignal): Promise<HistoryView> =>
  api.get<HistoryView>("/cellar/history", signalOnly(signal));

/** Where a bottle was before an action, as the server reports it (`previous`), for Undo. */
export type Place = BottleActionResult["previous"];

/**
 * `PATCH /bottles/:id { action: "open" }`. The server opens a bottle only while it is in the cellar, so sending it
 * again cannot open it twice: a repeat answers 409, "That bottle has already been opened." (features/cellar/actions.ts
 * reads that as done when the first try's answer was lost).
 */
export const openBottle = (api: ApiClient, bottleId: string): Promise<BottleActionResult> =>
  api.patch<BottleActionResult>(`/bottles/${at(bottleId)}`, { action: "open" });

/**
 * `PATCH /bottles/:id { action: "remove", reason }`: out of the cellar without being opened, for a mistake or a broken
 * bottle ("removed") or because it was given away ("gifted"). Only while it is in the cellar; its refusal does not say
 * why it is gone, so after a lost answer History is read first (features/cellar/take-out.ts).
 */
export const removeBottle = (
  api: ApiClient,
  bottleId: string,
  reason: "removed" | "gifted",
): Promise<BottleActionResult> =>
  api.patch<BottleActionResult>(`/bottles/${at(bottleId)}`, { action: "remove", reason });

/**
 * `PATCH /bottles/:id { action: "setYear", year }` (null: non-vintage): this one bottle moves to that vintage of the same
 * wine, which the answer names. A bottle that has that year already is answered as it is, so a repeat is harmless; one
 * that was opened meanwhile is refused (409).
 */
export const setBottleYear = (
  api: ApiClient,
  bottleId: string,
  year: number | null,
): Promise<BottleActionResult> =>
  api.patch<BottleActionResult>(`/bottles/${at(bottleId)}`, { action: "setYear", year });

/**
 * `PATCH /bottles/:id { action: "restore", to }`: back in the cellar (Undo, or "put back" from History), in `to` when
 * that spot is still free (else without a place). A bottle already back in the cellar is answered as it is, so a
 * repeat is harmless.
 */
export const restoreBottle = (
  api: ApiClient,
  bottleId: string,
  to: Place = { locationId: null, row: null, col: null },
): Promise<BottleActionResult> =>
  api.patch<BottleActionResult>(`/bottles/${at(bottleId)}`, { action: "restore", to }).then(landed);
