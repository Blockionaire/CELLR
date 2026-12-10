import "server-only";
import type { Db } from "@/server/db/clients";
import type { ActionSpec } from "./ledger";

/**
 * Before a guarded deletion: which rows it is about to delete, read AS the person (row-level security: only their
 * own rows come back), so their ids can be written to the ledger first. A read that fails throws: the deletion is
 * then not attempted (fail closed). Nothing found: nothing to write, and the deletion (which will find nothing
 * either) runs unguarded.
 */
export function createPrivacySubjects(db: Db, userId: string) {
  const ids = async (
    query: PromiseLike<{ data: { id: string }[] | null; error: unknown }>,
  ): Promise<string[]> => {
    const { data, error } = await query;
    if (error) throw new Error("privacy ledger: subjects unreadable");
    return (data ?? []).map((r) => r.id);
  };
  const specs = (kind: ActionSpec["kind"], list: string[]): ActionSpec[] =>
    list.map((id) => ({ kind, fields: [id], auth: "user" }));
  return {
    /** My tasting of a bottle. */
    tastings: async (bottleId: string) =>
      specs(
        "tasting",
        await ids(db.from("tastings").select("id").eq("user_id", userId).eq("bottle_id", bottleId)),
      ),
    /** This phone's subscription. */
    push: async (endpoint: string) =>
      specs("push", await ids(db.from("push_subscriptions").select("id").eq("endpoint", endpoint))),
    /** Every kept Sommelier conversation of mine ("new conversation" clears them all). */
    conversations: async () =>
      specs(
        "conversation",
        await ids(db.from("sommelier_conversations").select("id").eq("user_id", userId)),
      ),
  };
}
export type PrivacySubjects = ReturnType<typeof createPrivacySubjects>;
