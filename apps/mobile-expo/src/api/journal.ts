import type { JournalView } from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * MY RATINGS: `GET /api/v1/tastings/mine`, the signed-in person's own tastings in the active household (never another
 * member's), newest first, with the summary over all of them. A rating is changed through `PUT /bottles/:id/tasting`
 * (api/tastings.ts).
 */
export const fetchJournal = (api: ApiClient, signal?: AbortSignal): Promise<JournalView> =>
  api.get<JournalView>("/tastings/mine", signal ? { signal } : undefined);
