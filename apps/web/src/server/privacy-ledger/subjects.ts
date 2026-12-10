import "server-only";
import type { FriendEntry } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import type { ActionSpec } from "./ledger";

/**
 * Before a guarded deletion: which rows it is about to delete, read AS the person (row-level security: only their
 * own rows come back), so their ids can be written to the ledger first. A client-supplied id is always resolved here
 * first: an id that is not theirs never gets a ledger record (it finds nothing, and the deletion refuses on its own). A read that fails throws: the deletion is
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
  /** My published review of a tasting, which its deletion takes with it (the tasting's own trigger). */
  const reviewOf = async (tastingId: string): Promise<ActionSpec[]> => {
    const { data, error } = await db.rpc("my_community_review", { p_tasting_id: tastingId });
    if (error) throw new Error("privacy ledger: subjects unreadable");
    const review = data as { id?: unknown; status?: unknown } | null;
    return review && typeof review.id === "string" && review.status === "published"
      ? [{ kind: "review", fields: [review.id], auth: "user", outcome: "author" }]
      : [];
  };
  return {
    /** My tasting of a bottle, and the published review it takes with it. */
    tastings: async (bottleId: string) => {
      const list = await ids(
        db.from("tastings").select("id").eq("user_id", userId).eq("bottle_id", bottleId),
      );
      const reviews = await Promise.all(list.map(reviewOf));
      return [...specs("tasting", list), ...reviews.flat()];
    },
    /** My own review, when there is something of it to remove (checked as me, in the database). */
    review: async (reviewId: string): Promise<ActionSpec[]> => {
      const { data, error } = await db.rpc("privacy_ledger_my_review", { p_review: reviewId });
      if (error) throw new Error("privacy ledger: subjects unreadable");
      return data === true
        ? [{ kind: "review", fields: [reviewId], auth: "user", outcome: "author" }]
        : [];
    },
    /** My own photo contribution (row-level security: only my own come back). */
    submission: async (submissionId: string) =>
      specs(
        "submission",
        await ids(
          db
            .from("bottle_photo_submissions")
            .select("id")
            .eq("id", submissionId)
            .eq("user_id", userId),
        ),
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

/**
 * Declining a friend request deletes it: only a request TO me that is still pending is written to the ledger (from my
 * own list, read as me). Any other id gets no ledger record; the decline then refuses on its own.
 */
export const declinedRequest = (
  mine: readonly FriendEntry[] | null,
  friendshipId: string,
): ActionSpec[] =>
  (mine ?? [])
    .filter(
      (f) =>
        f.friendshipId === friendshipId && f.status === "pending" && f.direction === "incoming",
    )
    .map((f) => ({ kind: "friendship", fields: [f.friendshipId], auth: "user" }));
