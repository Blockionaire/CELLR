import type { SmartStorageUnitView } from "@cellr/domain";
import { ApiError, type ApiClient } from "./client";

/**
 * WHAT EACH PLACE IS BUILT AS, read from the website's Smart Cellar API: `GET /api/v1/smart-cellar/storage`, every
 * place of the active household with its template (a single, dual-zone or undercounter wine cooler, a rack, ...), its
 * temperature zones and its look (colour, door, light). Read only: the app never writes a layout here.
 *
 * The Smart Cellar API is a gated server feature (`CELLR_SMART_CELLAR`): where it is closed it answers 404, and 403
 * where it is not for this person. Both mean "nothing more is known here", so the answer is null and every place is
 * drawn as its kind, rows and columns, exactly as before. Anything else that goes wrong is an error, as any read's.
 */
export async function fetchSmartPlaces(
  api: ApiClient,
  signal?: AbortSignal,
): Promise<SmartStorageUnitView[] | null> {
  try {
    return await api.get<SmartStorageUnitView[]>(
      "/smart-cellar/storage",
      signal ? { signal } : undefined,
    );
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  }
}
