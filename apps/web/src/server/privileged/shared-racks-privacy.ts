import "server-only";
import { SharedRacksPrivacyOpsSchema, type SharedRacksPrivacyOps } from "@cellr/domain";
import { assertAdmin, type AdminSession } from "@/server/admin/access";
import { createServiceClient } from "./client";
import { isMissingStep } from "./db-errors";

/**
 * Shared Racks privacy and retention, for System › Health (migration 20261216000066_shared_racks.sql, section 8): the
 * operator's counts from public.admin_shared_racks_privacy(), with the service role. Counts and two moments only: never
 * a name, an id or a rack's name (the schema is strict and refuses anything more).
 * "missing" = the migration is not applied here; null = no service role.
 */
export async function readSharedRacksPrivacy(
  session: AdminSession,
): Promise<SharedRacksPrivacyOps | "missing" | null> {
  assertAdmin(session);
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db.rpc("admin_shared_racks_privacy");
  if (error) {
    if (isMissingStep(error, "admin_shared_racks_privacy")) return "missing";
    throw Object.assign(new Error("admin_shared_racks_privacy failed"), {
      code: error.code || "unknown",
    });
  }
  return SharedRacksPrivacyOpsSchema.parse(data);
}
