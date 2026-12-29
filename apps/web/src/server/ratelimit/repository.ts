import "server-only";
import {
  appRateLimitRetryAfter,
  consumeAppRateLimit,
  releaseAppRateLimit,
  reserveAppRateLimit,
} from "@/server/privileged/rate-limits";

export interface RateLimitRepository {
  /** True when the call is allowed (and has been counted); false when the limit is already reached. */
  consume(bucket: string, limit: number, windowSeconds: number): Promise<boolean>;
  /** Seconds until a call under `limit` is allowed again (0: now); null when the store cannot say. */
  retryAfter(bucket: string, limit: number, windowSeconds: number): Promise<number | null>;
  /**
   * Counts one call now and answers its event, to be given back if the call fails (0097); null when the limit is
   * already reached; "unavailable" when the database step is not taken yet (then nothing was counted).
   */
  reserve(
    bucket: string,
    limit: number,
    windowSeconds: number,
  ): Promise<number | null | "unavailable">;
  /** Gives one reserved event back: true when it was, false when it no longer could be (not again, not old ones). */
  release(event: number): Promise<boolean>;
}

/** Sliding-window limiter kept in Postgres (no Redis at this scale). Per user, per named bucket. */
export function createRateLimitRepository(userId: string): RateLimitRepository {
  return {
    consume: (bucket, limit) => consumeAppRateLimit(userId, bucket, limit),
    retryAfter: (bucket, limit) => appRateLimitRetryAfter(userId, bucket, limit),
    reserve: (bucket, limit) => reserveAppRateLimit(userId, bucket, limit),
    release: (event) => releaseAppRateLimit(userId, event),
  };
}
