import {
  SaveMyValueSchema,
  type PriceGapsView,
  type PriceStep,
  type VintageInsightView,
  type WriteProfile,
} from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * WHAT THE AI CAN ADD TO A WINE, on the web's own /api/v1 routes. Reading what is stored is `fetchInsight`
 * (api/cellar.ts). The `POST`s here can make a paid AI call: they are sent only for a tap, only after the consent gate
 * said yes, and only by features/cellar/insight-ask.ts (one wine) and features/insights/price-rounds.ts (the missing
 * prices, one after the other). The server has the limits (a profile is written once, a
 * value is looked up at most once a month, an hourly allowance) and keeps every answer.
 */

/**
 * How long the app waits for the answer of a paid ask: one AI call of the server (at most 60 s) and what goes with it,
 * so that the app hears the outcome itself ("no trustworthy price", a failure, the answer). With the usual 20 s it gave
 * up first, and an outcome that stores nothing then looked like no answer at all: the next tap paid again. A profile
 * can take longer than this; features/cellar/insight-ask.ts then reads what the server stored.
 */
export const PAID_ASK_TIMEOUT_MS = 70_000;
const paid = (options?: RequestOptions): RequestOptions => ({
  timeoutMs: PAID_ASK_TIMEOUT_MS,
  ...options,
});

const at = (id: string) => encodeURIComponent(id);

/**
 * `POST /cellar/:vintageId/insight { rewriteIn? }`: a profile written by the AI, or the stored one when that is final.
 * `rewriteIn`: one in another language, written again in this one.
 */
export const askProfile = (
  api: ApiClient,
  vintageId: string,
  options?: RequestOptions,
  write: WriteProfile = {},
): Promise<VintageInsightView> =>
  api.post<VintageInsightView>(`/cellar/${at(vintageId)}/insight`, write, paid(options));

/** `POST /cellar/:vintageId/value`: what a bottle sells for, looked up on the web. 404: no trustworthy source. */
export const askValue = (
  api: ApiClient,
  vintageId: string,
  options?: RequestOptions,
): Promise<VintageInsightView> =>
  api.post<VintageInsightView>(`/cellar/${at(vintageId)}/value`, {}, paid(options));

/** `GET /cellar/prices`: which wines in the cellar have no price, and whether they can be looked up here. No AI. */
export const fetchPriceGaps = (api: ApiClient, options?: RequestOptions): Promise<PriceGapsView> =>
  api.get<PriceGapsView>("/cellar/prices", options);

/** `POST /cellar/prices`: the missing price of one wine, or why the server does not look it up. */
export const askPrice = (
  api: ApiClient,
  vintageId: string,
  options?: RequestOptions,
): Promise<PriceStep> => api.post<PriceStep>("/cellar/prices", { vintageId }, paid(options));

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
