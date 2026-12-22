import "server-only";
import { isConversationSummary, isStoredAnswer, withoutInvalidInteractive } from "@cellr/domain";
import type {
  ExchangeEntry,
  HistoryExchangeEntry,
  RecordedExchange,
  RecordedHistoryExchange,
} from "@/server/sommelier/types";
import { logError } from "@/server/log";
import { createServiceClient } from "./client";

/**
 * Keeps a question and the sommelier's answer in the person's conversation (migration 0046). Service role only:
 * people cannot write their own conversation, so what is kept as the answer is exactly what this server answered.
 * The person is the signed-in user of this request (from the verified session, never from the client) and the
 * household is their active one; the database checks they belong to it.
 *
 * Never fails the question: the answer has already been given (and paid for). Null when it could not be kept: no
 * service key, the database step not taken yet, or any other failure (logged with ids only).
 */
export async function recordSommelierExchange(
  entry: ExchangeEntry,
): Promise<RecordedExchange | null> {
  const db = createServiceClient();
  if (!db) return null;
  try {
    const { data, error } = await db.rpc("sommelier_record_exchange", {
      p_user_id: entry.userId,
      p_household_id: entry.householdId,
      p_question_id: entry.questionId,
      p_question: entry.question,
      p_answer: entry.answer as never,
      p_model: entry.model as string,
      p_question_kind: entry.questionKind,
    });
    if (error) {
      // Before the database step (PGRST202: no such function) there is simply nothing to keep it in.
      if (error.code !== "PGRST202" && error.code !== "42883")
        logError("sommelier_exchange_not_kept", error, { code: error.code ?? null });
      return null;
    }
    const row = data as {
      conversationId?: unknown;
      messageId?: unknown;
      replayed?: unknown;
      answer?: unknown;
    } | null;
    if (typeof row?.conversationId !== "string" || typeof row.messageId !== "string") return null;
    return {
      conversationId: row.conversationId,
      messageId: row.messageId,
      replayed: row.replayed === true,
      // A replayed answer comes back from the database: its `interactive` part is checked like any kept one.
      answer: isStoredAnswer(row.answer) ? withoutInvalidInteractive(row.answer) : null,
    };
  } catch (error) {
    logError("sommelier_exchange_not_kept", error);
    return null;
  }
}

/**
 * The same for the history (migration 0084, switch `sommelier_conversations`): the question and its answer go into
 * the conversation named, or begin a new one. The database checks that the conversation is this person's own live
 * one in this household; anything else is refused there and nothing is kept.
 *
 * Never fails the question either. Null when it could not be kept, the conversation having been deleted meanwhile
 * included (logged with ids only, never a word of the question or the answer).
 */
export async function recordSommelierHistoryExchange(
  entry: HistoryExchangeEntry,
): Promise<RecordedHistoryExchange | null> {
  const db = createServiceClient();
  if (!db) return null;
  try {
    const { data, error } = await db.rpc("sommelier_record_exchange_v2", {
      p_user_id: entry.userId,
      p_household_id: entry.householdId,
      p_conversation_id: entry.conversationId as string,
      p_question_id: entry.questionId,
      p_reservation: entry.reservation,
      p_question: entry.question,
      p_answer: entry.answer as never,
      p_model: entry.model as string,
      p_question_kind: entry.questionKind,
    });
    if (error) {
      // P0002: the conversation was deleted (or expired) while the answer was being written, or "delete all" took
      // its reservation. Not an error to log.
      if (error.code !== "PGRST202" && error.code !== "42883" && error.code !== "P0002")
        logError("sommelier_exchange_not_kept", error, { code: error.code ?? null });
      return null;
    }
    const row = data as Record<string, unknown> | null;
    if (typeof row?.conversationId !== "string" || typeof row.messageId !== "string") return null;
    return {
      conversationId: row.conversationId,
      messageId: row.messageId,
      replayed: row.replayed === true,
      answer: isStoredAnswer(row.answer) ? withoutInvalidInteractive(row.answer) : null,
      conversation: isConversationSummary(row.conversation) ? row.conversation : null,
    };
  } catch (error) {
    logError("sommelier_exchange_not_kept", error);
    return null;
  }
}
