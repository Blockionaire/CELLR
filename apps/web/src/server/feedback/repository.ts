import "server-only";
import { addBetaFeedback } from "@/server/privileged/server-calls";
import type { FeedbackRepository } from "./types";

/**
 * Feedback is stored by the server only (0078), for this request's person, after the feedback budget is spent.
 * Nothing is read back, because nobody may read feedback through the app.
 */
export function createFeedbackRepository(userId: string): FeedbackRepository {
  return {
    add: ({ category, message, location, device }) =>
      addBetaFeedback(userId, { category, message, location, device }),
  };
}
