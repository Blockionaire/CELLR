import "server-only";
import { isAuthApiError } from "@supabase/supabase-js";
import { logError } from "@/server/log";
import { createServiceClient } from "./client";

/** Whether this deployment is able to delete accounts at all (it needs the service key). */
export const canDeleteAccounts = (): boolean => createServiceClient() !== null;

/**
 * What became of deleting a sign-in. `refused`: certain that it was not deleted (no service key, or Supabase Auth
 * answered with one of the refusals in REFUSED_BY_AUTH, which come before it deletes anything). `unknown`: it may
 * have been deleted (no answer, a cut-off one, a server error, a 404: no such user, which an earlier attempt may
 * have caused, and any other answer this code does not know).
 */
export type AuthUserDeletion = "deleted" | "refused" | "unknown";

/**
 * The Auth answers that certainly deleted nothing, by status AND code: 400 a malformed request, 401 and 403 a key
 * that is not the service role's, 429 a limit. An allowlist on purpose: a code or status Auth may add later, a code
 * under another status, or an answer whose meaning is not certain (404, 409, 422, every 5xx) falls to `unknown`,
 * and the client then checks whether the sign-in still works.
 */
const REFUSED_BY_AUTH: Record<string, number> = {
  bad_json: 400,
  validation_failed: 400,
  no_authorization: 401,
  bad_jwt: 403,
  not_admin: 403,
  over_request_rate_limit: 429,
};

const certainlyRefused = (error: unknown): boolean =>
  isAuthApiError(error) &&
  typeof error.code === "string" &&
  Object.hasOwn(REFUSED_BY_AUTH, error.code) &&
  REFUSED_BY_AUTH[error.code] === error.status;

/**
 * Removes a person's sign-in. Only the service role may, which is why this lives here and nowhere else; the
 * caller has already made sure it is the person themselves, and has taken their households into account.
 * Everything that belongs to the person alone (profile, favourites, ratings) goes with it by cascade.
 */
export async function deleteAuthUser(userId: string): Promise<AuthUserDeletion> {
  const db = createServiceClient();
  if (!db) return "refused";
  const { error } = await db.auth.admin.deleteUser(userId);
  if (!error) return "deleted";
  logError("account_delete_failed", error);
  return certainlyRefused(error) ? "refused" : "unknown";
}
