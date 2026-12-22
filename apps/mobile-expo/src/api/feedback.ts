import type { SubmitFeedback } from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * FEEDBACK (WP8): what the person chooses to tell the CELLR team, through the web's own route
 * (`POST /api/v1/feedback`, apps/web/src/app/api/v1/feedback/route.ts). Nothing is collected behind their back
 * (packages/domain/src/feedback.ts): the words they typed, a category, optionally where it happened and a coarse
 * device line they were shown. Not idempotent: after a lost answer the screen says it may have been sent, and that
 * sending again could send it twice.
 */
export const sendFeedback = (
  api: ApiClient,
  feedback: SubmitFeedback,
  options?: RequestOptions,
): Promise<{ ok: true }> => api.post<{ ok: true }>("/feedback", feedback, options);
