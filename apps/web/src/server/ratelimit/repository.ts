import "server-only";
import type { Db } from "@/server/db/clients";
import { mapDbError } from "@/server/db/errors";

export interface RateLimitRepository {
  /** True when the call is allowed (and has been counted); false when the limit is already reached. */
  consume(bucket: string, limit: number, windowSeconds: number): Promise<boolean>;
  /**
   * Seconds until this person's oldest counted call in the window leaves it (0: nothing counted). Reads only; null
   * when the database does not have the function yet (migration 0064 not applied).
   */
  /** Seconds until a call under `limit` is allowed again (0: now); null when the store cannot say. */
  retryAfter(bucket: string, limit: number, windowSeconds: number): Promise<number | null>;
}

/** Sliding-window limiter kept in Postgres (no Redis at this scale). Per user, per named bucket. */
export function createRateLimitRepository(db: Db): RateLimitRepository {
  return {
    async consume(bucket, limit, windowSeconds) {
      const { data, error } = await db.rpc("consume_rate_limit", {
        p_bucket: bucket,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (error) throw mapDbError(error);
      return data;
    },
    async retryAfter(bucket, limit, windowSeconds) {
      const { data, error } = await db.rpc("rate_limit_retry_after", {
        p_bucket: bucket,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (error) {
        // Not installed yet (PGRST202 / 42883): the limit still holds, only the time is not said.
        if (error.code === "PGRST202" || error.code === "42883") return null;
        throw mapDbError(error);
      }
      return typeof data === "number" && Number.isInteger(data) && data >= 0 ? data : null;
    },
  };
}
