import { CATALOG_SEARCH, type CatalogSearchResponse, type WineSummary } from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * FINDING A WINE for an add by hand (WP5), through the routes the web's "Which wine?" uses:
 *
 * - `GET /api/v1/catalog/search?q=&limit=`: the household's own wines, the CELLR catalogue and records of sources
 *   CELLR may show, ranked and bounded by the database. Rate-limited (429). `available: false` when the database step
 *   is not there in this deployment: the app then filters the household's own list instead.
 * - `GET /api/v1/wines`: the wines the household can choose from (its own and the catalogue's), for that fallback.
 *
 * The answers are not kept in the query cache: the search controller (features/add/search.ts) holds the last few
 * for one screen, which is keyed by person and household, so nothing outlives either.
 */

/** `GET /catalog/search`: at most `limit` wines for what was typed. A cancelled `signal` stops the request. */
export function searchCatalog(
  api: ApiClient,
  query: string,
  signal?: AbortSignal,
  limit: number = CATALOG_SEARCH.defaultLimit,
): Promise<CatalogSearchResponse> {
  const params = new URLSearchParams({
    q: query.slice(0, CATALOG_SEARCH.maxInput),
    limit: String(limit),
  });
  return api.get<CatalogSearchResponse>(
    `/catalog/search?${params.toString()}`,
    signal ? { signal } : undefined,
  );
}

/** `GET /wines`: the household's own wines and the catalogue's, for filtering on the phone. */
export const fetchWines = (api: ApiClient, signal?: AbortSignal): Promise<WineSummary[]> =>
  api.get<WineSummary[]>("/wines", signal ? { signal } : undefined);
