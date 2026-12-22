import { SaveTastingSchema, type SaveTasting, type TastingView } from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * "How was it?" for an opened bottle, through the web's /api/v1 routes. `PUT` replaces the person's earlier answer
 * and `DELETE` takes it back, so either can be sent again after a lost answer without doing anything twice.
 */

const at = (id: string) => encodeURIComponent(id);

/** `PUT /bottles/:id/tasting { score, descriptors, note }`, checked with the domain's schema before it is sent. */
export const saveTasting = async (
  api: ApiClient,
  bottleId: string,
  tasting: SaveTasting,
): Promise<TastingView> =>
  api.put<TastingView>(`/bottles/${at(bottleId)}/tasting`, SaveTastingSchema.parse(tasting));

/** `DELETE /bottles/:id/tasting`: `deleted` is false when there was nothing (any more) to take back. */
export const deleteTasting = (api: ApiClient, bottleId: string): Promise<{ deleted: boolean }> =>
  api.delete<{ deleted: boolean }>(`/bottles/${at(bottleId)}/tasting`);
