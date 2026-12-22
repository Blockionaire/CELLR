import "server-only";
import { DomainError } from "@cellr/domain";
import { mapDbError } from "@/server/db/errors";
import { createServiceClient } from "./client";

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
