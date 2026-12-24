import {
  BottleExtrasSchema,
  UpdatePurchaseSchema,
  type BottleExtras,
  type BottleExtrasView,
  type UpdatePurchase,
} from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * WHAT ONLY THE HOUSEHOLD KNOWS ABOUT ITS BOTTLES, on the web's own /api/v1 routes: what was paid (all bottles of a wine
 * in the cellar at once), and per bottle whether it was bought or a gift, and what it is kept for. Every write states
 * the whole new value, so sending one again after a lost answer changes nothing more. Each body is checked with the
 * domain's schema before it is sent, as the server will check it.
 */

const at = (id: string) => encodeURIComponent(id);

/** `GET /cellar/:vintageId/extras`. `ready` is false while the server cannot keep extras: nothing is offered then. */
export interface ExtrasView {
  ready: boolean;
  items: BottleExtrasView[];
}

export const fetchExtras = (
  api: ApiClient,
  vintageId: string,
  signal?: AbortSignal,
): Promise<ExtrasView> =>
  api.get<ExtrasView>(`/cellar/${at(vintageId)}/extras`, signal ? { signal } : undefined);

/** `PUT /bottles/:id/extras`: replaces what is known about one bottle. */
export const saveExtras = async (
  api: ApiClient,
  bottleId: string,
  extras: BottleExtras,
): Promise<BottleExtrasView> =>
  api.put<BottleExtrasView>(`/bottles/${at(bottleId)}/extras`, BottleExtrasSchema.parse(extras));

/** `PATCH /cellar/:vintageId/purchase`: what was paid, when and where, for every bottle of it in the cellar. */
export const updatePurchase = async (
  api: ApiClient,
  vintageId: string,
  patch: UpdatePurchase,
): Promise<{ updated: number }> =>
  api.patch<{ updated: number }>(
    `/cellar/${at(vintageId)}/purchase`,
    UpdatePurchaseSchema.parse(patch),
  );
