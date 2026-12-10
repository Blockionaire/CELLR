import "server-only";
import { DomainError } from "@cellr/domain";
import type { RateLimitRepository } from "./repository";

export interface RateLimit {
  bucket: string;
  limit: number;
  windowSeconds: number;
}

/** Well-known limits live here so every endpoint spends from the same, reviewable budget. */
export const LIMITS = {
  events: { bucket: "events", limit: 120, windowSeconds: 60 },
  /** Photos take storage and, for scans, money: a generous but finite budget. */
  uploads: { bucket: "uploads", limit: 60, windowSeconds: 3600 },
  /** A conversation costs money too: a long evening of questions is fine, a script is not. */
  chat: { bucket: "chat", limit: 60, windowSeconds: 3600 },
  /** Sommelier 3.0's engines cost no model call, so more is allowed; a loop is still stopped. */
  sommelierEngine: { bucket: "sommelier_engine", limit: 300, windowSeconds: 3600 },
  /** A full copy of the household's data is a big read: plenty for a person, not for a loop. */
  export: { bucket: "export", limit: 10, windowSeconds: 3600 },
  /**
   * An export with a shared-rack history has no limit of lines (ADR-010 §15.5): it is streamed for up to the route's
   * maxDuration (60 s). ONE AT A TIME: one start in any 70 s, so two can never run side by side (a second is refused
   * at once, before anything is read); counted under an advisory lock in consume_rate_limit, so two at the same
   * moment cannot both pass.
   */
  exportStream: { bucket: "export_stream", limit: 1, windowSeconds: 70 },
  /** ...and A FEW AN HOUR: enough to retry a failed download, never a loop on the database. */
  exportStreamHour: { bucket: "export_stream_hour", limit: 4, windowSeconds: 3600 },
  /** Every label read costs money: a person scanning a whole case is fine, a script is not. */
  scans: { bucket: "scans", limit: 40, windowSeconds: 3600 },
  /** A wine profile costs a call each; a person going through a cellar is fine, a loop is not. */
  insights: { bucket: "insights", limit: 40, windowSeconds: 3600 },
  /** A price lookup searches the web and costs the most; once a month per wine is the rule anyway. */
  valuations: { bucket: "valuations", limit: 30, windowSeconds: 3600 },
  /** Bringing a whole cellar in is heavy and rarely needed more than once. */
  import: { bucket: "import", limit: 6, windowSeconds: 3600 },
  /** Koopcheck comparisons read the whole cellar and taste (no AI): plenty for a shop visit, not for a loop. */
  purchaseCheck: { bucket: "purchase_check", limit: 120, windowSeconds: 3600 },
  /** Beta feedback: plenty for a person with a lot to say, not for a script filling the inbox. */
  feedback: { bucket: "feedback", limit: 10, windowSeconds: 3600 },
  /** Wine-name autocomplete: a debounced search per pause in typing; a long evening of entry, not a scraper. */
  catalogSearch: { bucket: "catalog_search", limit: 600, windowSeconds: 3600 },
} as const satisfies Record<string, RateLimit>;

/**
 * The scan budget for a plan's allowance (Scanner 2.0): the same `scans` bucket as always, so readings made before
 * and after a plan or a setting changes count against one window. With the default allowance this is `LIMITS.scans`.
 */
export const scanLimitOf = (allowance: { limit: number; windowSeconds: number }): RateLimit => ({
  bucket: LIMITS.scans.bucket,
  limit: allowance.limit,
  windowSeconds: allowance.windowSeconds,
});

export function createRateLimiter(repo: RateLimitRepository) {
  return {
    /** Counts this call, or throws RATE_LIMITED (retryable) when the budget is spent. */
    async enforce({ bucket, limit, windowSeconds }: RateLimit): Promise<void> {
      if (!(await repo.consume(bucket, limit, windowSeconds))) {
        throw new DomainError("RATE_LIMITED", undefined, { retryable: true });
      }
    },
  };
}

export type RateLimiter = ReturnType<typeof createRateLimiter>;
