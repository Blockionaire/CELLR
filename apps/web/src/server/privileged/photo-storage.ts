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
 * How many bytes and files of a household's label photos are kept (public.household_photo_use, 0095: every file of the
 * household's folder in bottle-images), with the service role: the function is closed to people. The caller passes a
 * household the signed-in person is in, which the image service has already resolved (the active one, or the one of a
 * photo the session could read). "missing" before the migration; null without the service role. Throws when the
 * database does not answer, or when `signal` ends the wait (the service gives up after a few seconds).
 */
export async function readHouseholdPhotoUse(
  householdId: string,
  signal?: AbortSignal,
): Promise<PhotoUse | "missing" | null> {
  const db = createServiceClient();
  if (!db) return null;
  const call = db.rpc("household_photo_use", { p_household: householdId });
  const { data, error } = await (signal ? call.abortSignal(signal) : call);
  if (error) {
    if (missing(error)) return "missing";
    throw Object.assign(new Error("household_photo_use failed"), { code: error.code });
  }
  return UseSchema.parse(data);
}
