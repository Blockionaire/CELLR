import type {
  ScanAccess,
  ScanSessionItems,
  ScanSessionStart,
  ScanSessionSummary,
  ScanSessionTotals,
} from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * SCAN SESSIONS: the web's batch routes (`/api/v1/scan-sessions`, apps/web/src/server/scan-sessions/), used by the
 * app's batch scan (scan/batch.ts) exactly as the web's batch uses them. The server decides whether a household may
 * scan a batch, counts its photos (at most 30 different ones, 20 on the screen and 10 retakes) and readings (3 per
 * photo), and keeps each photo's latest answer, so that an answer lost on the way is asked for again for free.
 */

/** `GET /scan-sessions/access`: whether this household may scan a batch now, and how many photos one holds. */
export const fetchScanAccess = (api: ApiClient, signal?: AbortSignal): Promise<ScanAccess> =>
  api.get<ScanAccess>("/scan-sessions/access", signal ? { signal } : undefined);

/**
 * `POST /scan-sessions`: starts the batch its photos are sent with. `session: null`: this server keeps no sessions,
 * and every photo is an ordinary scan. Refused with FORBIDDEN when this household may not scan a batch.
 */
export const startScanSession = (
  api: ApiClient,
  options?: RequestOptions,
): Promise<{ session: ScanSessionStart | null }> =>
  api.post<{ session: ScanSessionStart | null }>("/scan-sessions", {}, options);

/**
 * `GET /scan-sessions/:id/items`: what the server answered for each photo of the batch. Free, and changes nothing:
 * the way to get a lost answer back without paying for a second reading. NOT_FOUND: no such batch any more.
 */
export const fetchSessionItems = (
  api: ApiClient,
  sessionId: string,
  options?: RequestOptions,
): Promise<ScanSessionItems> =>
  api.get<ScanSessionItems>(`/scan-sessions/${encodeURIComponent(sessionId)}/items`, options);

/**
 * `POST /scan-sessions/:id/complete`: closes the batch with what it came to (counts only). NOT_FOUND or CONFLICT:
 * the batch is gone or was replaced; nothing to close.
 */
export const completeScanSession = (
  api: ApiClient,
  sessionId: string,
  summary: ScanSessionSummary,
  options?: RequestOptions,
): Promise<ScanSessionTotals> =>
  api.post<ScanSessionTotals>(
    `/scan-sessions/${encodeURIComponent(sessionId)}/complete`,
    summary,
    options,
  );
