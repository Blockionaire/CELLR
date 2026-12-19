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
