import { SaveMyValueSchema, type VintageInsightView } from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * WHAT THE AI CAN ADD TO A WINE, on the web's own /api/v1 routes. Reading what is stored is `fetchInsight`
 * (api/cellar.ts). The two `POST`s here can make a paid AI call: they are sent only for a tap, only after the consent
 * gate said yes, and only by features/cellar/insight-ask.ts. The server has the limits (a profile is written once, a
 * value is looked up at most once a month, an hourly allowance) and keeps every answer.
 */

const at = (id: string) => encodeURIComponent(id);

/** `POST /cellar/:vintageId/insight`: a profile written by the AI, or the stored one when that is final. */
export const askProfile = (
  api: ApiClient,
  vintageId: string,
  options?: RequestOptions,
): Promise<VintageInsightView> =>
  api.post<VintageInsightView>(`/cellar/${at(vintageId)}/insight`, {}, options);

/** `POST /cellar/:vintageId/value`: what a bottle sells for, looked up on the web. 404: no trustworthy source. */
export const askValue = (
  api: ApiClient,
  vintageId: string,
  options?: RequestOptions,
): Promise<VintageInsightView> =>
  api.post<VintageInsightView>(`/cellar/${at(vintageId)}/value`, {}, options);

/** `PUT /cellar/:vintageId/insight { myValueCents }`: the household's own value per bottle; null clears it. No AI. */
export const saveMyValue = async (
  api: ApiClient,
  vintageId: string,
  myValueCents: number | null,
): Promise<VintageInsightView> =>
  api.put<VintageInsightView>(
    `/cellar/${at(vintageId)}/insight`,
    SaveMyValueSchema.parse({ myValueCents }),
  );
