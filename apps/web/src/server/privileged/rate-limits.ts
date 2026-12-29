import "server-only";
import { DomainError } from "@cellr/domain";
import { mapDbError } from "@/server/db/errors";
import { logWarn } from "@/server/log";
import { createServiceClient } from "./client";
import { isMissingStep } from "./db-errors";

/** userId is the verified session subject. Scan plans are resolved by the server before spending. */
export async function consumeAppRateLimit(userId: string, bucket: string, limit: number) {
  const db = createServiceClient();
  if (!db) throw new DomainError("INTERNAL");
  const { data, error } = await db.rpc("consume_app_rate_limit", {
    p_user: userId,
    p_bucket: bucket,
    ...(bucket === "scans" ? { p_scan_limit: limit } : {}),
  });
  if (error) throw mapDbError(error);
  return data;
}

/**
 * Seconds until this person's next call of one app budget is allowed (0: now), with the same budget and window as
 * consumeAppRateLimit. Reads only. Null when it cannot be told: no service role, or the database step
 * (20261230000080) not taken yet (PGRST202 / 42883); the limit itself still holds either way.
 */
export async function appRateLimitRetryAfter(
  userId: string,
  bucket: string,
  limit: number,
): Promise<number | null> {
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db.rpc("app_rate_limit_retry_after", {
    p_user: userId,
    p_bucket: bucket,
    ...(bucket === "scans" ? { p_scan_limit: limit } : {}),
  });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return null;
    throw mapDbError(error);
  }
  return typeof data === "number" && Number.isInteger(data) && data >= 0 ? data : null;
}

/** Said once per server instance: scans are counted up front until 0097 is applied. */
let reserveMissingSaid = false;

/**
 * Counts one scan now and answers its event id (migration 20270116000097), so it can be given back when the reading
 * fails; null when the budget is spent. "unavailable" when the step is not taken yet (PGRST202, or a 42883 that names
 * this very function) or there is no service role: the caller then counts as before. Any other failure throws, as
 * consumeAppRateLimit does; so does a function missing INSIDE it, which is a broken database and not a missing 0097.
 */
export async function reserveAppRateLimit(
  userId: string,
  bucket: string,
  limit: number,
): Promise<number | null | "unavailable"> {
  const db = createServiceClient();
  if (!db) return "unavailable";
  const { data, error } = await db.rpc("reserve_app_rate_limit", {
    p_user: userId,
    p_bucket: bucket,
    p_scan_limit: limit,
  });
  if (error) {
    if (isMissingStep(error, "reserve_app_rate_limit")) {
      if (!reserveMissingSaid) {
        reserveMissingSaid = true;
        logWarn("scan_reservation_unavailable", { reason: "migration_0097_not_applied" });
      }
      return "unavailable";
    }
    throw mapDbError(error);
  }
  return typeof data === "number" && Number.isSafeInteger(data) ? data : null;
}

/**
 * Gives one reserved scan back (20270116000097): only this person's, only once, only a recent one, and at most 20 per
 * person in any hour. False when it was not given back (the place then stays counted).
 */
export async function releaseAppRateLimit(userId: string, event: number): Promise<boolean> {
  const db = createServiceClient();
  if (!db) throw new DomainError("INTERNAL");
  const { data, error } = await db.rpc("release_app_rate_limit", {
    p_user: userId,
    p_event: event,
  });
  if (error) throw mapDbError(error);
  return data === true;
}
