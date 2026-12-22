import "server-only";
import {
  isStoredAnswer,
  withoutInvalidInteractive,
  SOMMELIER_RATINGS,
  type SavedSommelierMessage,
  type SommelierRating,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { isMissingTable, mapDbError, missingColumn } from "@/server/db/errors";
import type { SommelierConversationRepository } from "./types";

const isRating = (value: unknown): value is SommelierRating =>
  (SOMMELIER_RATINGS as readonly unknown[]).includes(value);

export function createSommelierConversationRepository(db: Db): SommelierConversationRepository {
  /**
   * The conversation's messages in order, each question with its key (migration 0084: `client_key`, the id the app
   * chose for it). Before 0084 there is no such column: a question's id is its key.
   */
  async function messagesOf(conversationId: string) {
    const withKey = await db
      .from("sommelier_messages")
      .select("id, role, content, answer, reply_to, client_key")
      .eq("conversation_id", conversationId)
      .order("seq");
    if (!withKey.error) return withKey.data;
    if (!missingColumn(withKey.error)) throw mapDbError(withKey.error);
    const before = await db
      .from("sommelier_messages")
      .select("id, role, content, answer, reply_to")
      .eq("conversation_id", conversationId)
      .order("seq");
    if (before.error) throw mapDbError(before.error);
    return before.data.map((m) => ({ ...m, client_key: null }));
  }

  /**
   * A question of this conversation by its key: `client_key` (0084), or, for a question kept before 0084 (no key),
   * its id. Never by the id alone: the database gives a question an id of its own where somebody else's message
   * already has the key as its id, and then only the key finds it. Before 0084 there is no key column and the id is
   * the key. The question's own id, or null.
   */
  async function questionByKey(conversationId: string, key: string): Promise<string | null> {
    const byKey = await db
      .from("sommelier_messages")
      .select("id")
      .eq("conversation_id", conversationId)
      .eq("role", "user")
      .eq("client_key", key)
      .maybeSingle();
    if (byKey.error && missingColumn(byKey.error)) return key;
    if (byKey.error) throw mapDbError(byKey.error);
    if (byKey.data) return byKey.data.id;
    const byId = await db
      .from("sommelier_messages")
      .select("id")
      .eq("conversation_id", conversationId)
      .eq("role", "user")
      .eq("id", key)
      .is("client_key", null)
      .maybeSingle();
    if (byId.error) throw mapDbError(byId.error);
    return byId.data?.id ?? null;
  }

  return {
    async current(householdId) {
      // Row-level security: only the person's own, still alive, in a household they belong to.
      const { data: conversation, error } = await db
        .from("sommelier_conversations")
        .select("id, last_activity_at")
        .eq("household_id", householdId)
        .maybeSingle();
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      if (!conversation) return null;

      const [messages, ratings] = await Promise.all([
        messagesOf(conversation.id),
        db
          .from("sommelier_feedback")
          .select("message_id, rating")
          .eq("conversation_id", conversation.id),
      ]);
      if (ratings.error) throw mapDbError(ratings.error);
      const rated = new Map(ratings.data.map((r) => [r.message_id, r.rating]));

      // Each question with its answer, in order. A question whose answer cannot be drawn is left out with it. An
      // `interactive` part that is no longer sound is taken off its answer; the answer (and the turn) stays.
      const answers = new Map(
        messages.filter((m) => m.role === "assistant").map((m) => [m.reply_to, m]),
      );
      const out: SavedSommelierMessage[] = [];
      for (const q of messages) {
        if (q.role !== "user" || q.content === null) continue;
        const a = answers.get(q.id);
        if (!a || !isStoredAnswer(a.answer)) continue;
        const rating = rated.get(a.id);
        // Shown under its key, the id the app chose for it: never an id the database had to give it instead.
        out.push({ id: q.client_key ?? q.id, role: "user", text: q.content });
        out.push({
          id: a.id,
          role: "assistant",
          answer: withoutInvalidInteractive(a.answer),
          rating: isRating(rating) ? rating : null,
        });
      }
      return { id: conversation.id, lastActivityAt: conversation.last_activity_at, messages: out };
    },

    async findExchange(householdId, questionId) {
      // Only from the live conversation in the household being asked in: row-level security shows only the
      // person's own, alive, in a household they still belong to; the household is narrowed here as well.
      const { data: conversation, error } = await db
        .from("sommelier_conversations")
        .select("id")
        .eq("household_id", householdId)
        .maybeSingle();
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      if (!conversation) return null;
      const question = await questionByKey(conversation.id, questionId);
      if (!question) return null;
      const { data, error: readError } = await db
        .from("sommelier_messages")
        .select("id, answer")
        .eq("conversation_id", conversation.id)
        .eq("reply_to", question)
        .maybeSingle();
      if (readError) throw mapDbError(readError);
      if (!data || !isStoredAnswer(data.answer)) return null;
      // The kept answer is the answer to a retry, also when its `interactive` part is no longer sound: it comes back
      // without that part, and the question is never asked (or paid for) a second time because of it.
      return {
        conversationId: conversation.id,
        messageId: data.id,
        answer: withoutInvalidInteractive(data.answer),
      };
    },

    async clear(userId) {
      const { error } = await db.from("sommelier_conversations").delete().eq("user_id", userId);
      if (error && isMissingTable(error)) return;
      if (error) throw mapDbError(error);
    },

    async rate(messageId, rating) {
      // The rating is recorded against the kept answer (its model and kind of question), never against what a
      // client says about it: the database function reads those itself.
      const { data, error } = await db.rpc("sommelier_set_feedback", {
        p_message_id: messageId,
        ...(rating ? { p_rating: rating } : {}),
      });
      if (error) throw mapDbError(error);
      return isRating(data) ? data : null;
    },
  };
}
