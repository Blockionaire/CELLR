import "server-only";
import { appRateLimitRetryAfter, consumeAppRateLimit } from "@/server/privileged/rate-limits";

export interface RateLimitRepository {
  /** True when the call is allowed (and has been counted); false when the limit is already reached. */
  consume(bucket: string, limit: number, windowSeconds: number): Promise<boolean>;
  /** Seconds until a call under `limit` is allowed again (0: now); null when the store cannot say. */
  retryAfter(bucket: string, limit: number, windowSeconds: number): Promise<number | null>;
}

/** Sliding-window limiter kept in Postgres (no Redis at this scale). Per user, per named bucket. */
export function createRateLimitRepository(userId: string): RateLimitRepository {
  return {
    consume: (bucket, limit) => consumeAppRateLimit(userId, bucket, limit),
    retryAfter: (bucket, limit) => appRateLimitRetryAfter(userId, bucket, limit),
  };
}
