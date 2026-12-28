import "server-only";
import { z } from "zod";
import { createServiceClient } from "./client";

const UseSchema = z.object({
  bytes: z.number().int().nonnegative(),
  files: z.number().int().nonnegative(),
});
export type PhotoUse = z.infer<typeof UseSchema>;

/** The database step (20270114000095) has not been taken yet. */
const missing = (error: { code?: string }) =>
  error.code === "PGRST202" || error.code === "42883" || error.code === "PGRST205";

/**
 * How many bytes and files of a household's label photos are kept (public.household_photo_use, 0095), with the service
 * role: the function is closed to people. The caller passes the active household of the signed-in person, which the
 * image service has already resolved. "missing" before the migration; null without the service role. Throws when the
 * database does not answer.
 */
export async function readHouseholdPhotoUse(
  householdId: string,
): Promise<PhotoUse | "missing" | null> {
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db.rpc("household_photo_use", { p_household: householdId });
  if (error) {
    if (missing(error)) return "missing";
    throw Object.assign(new Error("household_photo_use failed"), { code: error.code });
  }
  return UseSchema.parse(data);
}
