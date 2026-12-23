import "server-only";
import { isAuthApiError } from "@supabase/supabase-js";
import { logError } from "@/server/log";
import { createServiceClient } from "./client";

/** Whether this deployment is able to delete accounts at all (it needs the service key). */
export const canDeleteAccounts = (): boolean => createServiceClient() !== null;

/**
 * What became of deleting a sign-in. `refused`: certain that it was not deleted (no service key, or Supabase Auth
 * answered with a refusal, a 4xx, before it deleted anything). `unknown`: it may have been deleted (no answer, a
 * cut-off one, a server error, or a 404: no such user, which an earlier attempt may have caused).
 */
export type AuthUserDeletion = "deleted" | "refused" | "unknown";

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
  const refused =
    isAuthApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 404;
  return refused ? "refused" : "unknown";
}
