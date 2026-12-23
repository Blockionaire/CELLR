import "server-only";
import {
  DomainError,
  isConversationSummary,
  isStoredAnswer,
  withoutInvalidInteractive,
  SOMMELIER_RATINGS,
  type SavedSommelierMessage,
  type SommelierConversationSummary,
  type SommelierRating,
  type SommelierSearchResult,
} from "@cellr/domain";
import type { Database } from "@/server/db/database.types";
import { mapDbError } from "@/server/db/errors";
import type {
  HistoryBegin,
  HistoryCursor,
  HistoryReplay,
  HistoryWatch,
  SommelierHistoryRepository,
} from "@/server/sommelier/types";
import { createServiceClient } from "./client";

type Fns = Database["public"]["Functions"];
type HistoryFn =
  | "sommelier_list_conversations_as_user"
  | "sommelier_get_conversation_as_user"
  | "sommelier_search_conversations_as_user"
  | "sommelier_begin_exchange_as_user"
  | "sommelier_await_exchange_as_user"
  | "sommelier_release_exchange_as_user"
  | "sommelier_rename_conversation_as_user"
  | "sommelier_pin_conversation_as_user"
  | "sommelier_delete_conversation_as_user"
  | "sommelier_delete_all_conversations_as_user";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const isRating = (value: unknown): value is SommelierRating =>
  (SOMMELIER_RATINGS as readonly unknown[]).includes(value);
const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/**
 * P0002 is what every history function raises for a conversation that is not the person's own live one in this
 * household ('not_found', 'conversation_not_found'): one answer, whatever the reason. A question's key already used
 * for another conversation is 'key_conflict'; more than 50 pinned is 'too_many_pinned'.
 */
const mapError = (error: { code?: string | undefined; message?: string | undefined }) =>
  error.code === "P0002"
    ? new DomainError("NOT_FOUND")
    : error.message === "key_conflict"
      ? new DomainError("CONFLICT")
      : error.message === "too_many_pinned"
        ? new DomainError("VALIDATION", "At most 50 conversations can be pinned. Unpin one first.")
        : mapDbError(error);

/**
 * A kept answer as begin and watch return it ({state: 'replay', ...}), or null when it is not one. The kept answer is
 * the answer to a retry, also when its `interactive` part is no longer sound: it comes back without that part, and
 * the question is never asked (or paid for) a second time because of it.
 */
function replayOf(out: Row): HistoryReplay | null {
  const { conversationId, messageId, answer, conversation } = out;
  if (
    out.state !== "replay" ||
    typeof conversationId !== "string" ||
    typeof messageId !== "string" ||
    !isStoredAnswer(answer)
  )
    return null;
  return {
    state: "replay",
    conversationId,
    messageId,
    answer: withoutInvalidInteractive(answer),
    conversation: isConversationSummary(conversation) ? summary(conversation) : null,
  };
}

/** What the database returned is the conversation, or the read failed: a half-read conversation is never shown. */
function summary(value: unknown): SommelierConversationSummary {
  if (!isConversationSummary(value))
    throw new DomainError("INTERNAL", undefined, { retryable: true });
  const { id, title, titleSource, pinned, createdAt, lastActivityAt } = value;
  return { id, title, titleSource, pinned, createdAt, lastActivityAt };
}

function cursor(value: unknown): HistoryCursor | null {
  if (!isRow(value)) return null;
  const { pinned, activity, id } = value;
  return typeof pinned === "boolean" && typeof activity === "string" && typeof id === "string"
    ? { pinned, activity, id }
    : null;
}

/**
 * The history (migration 0084) of the person `userId` names: every call is one of the database's own functions,
 * run by the service role AS that person (their `*_as_user` call). No signed-in session can call any of them
 * (the server spends the budgets and checks the switch first); the database applies the person's own checks.
 * `userId` is this request's verified session subject, never a value from the client, and it goes last, so no
 * argument can ever name someone else.
 */
export function createSommelierHistoryRepository(userId: string): SommelierHistoryRepository {
  const rpc = <F extends HistoryFn>(fn: F, args: Omit<Fns[F]["Args"], "p_actor">) => {
    const db = createServiceClient();
    if (!db) throw new DomainError("INTERNAL");
    return db.rpc(fn, { ...args, p_actor: userId } as Fns[F]["Args"]);
  };
  return {
    async list(householdId, { limit, after }) {
      const { data, error } = await rpc("sommelier_list_conversations_as_user", {
        p_household_id: householdId,
        ...(limit ? { p_limit: limit } : {}),
        ...(after
          ? { p_after_pinned: after.pinned, p_after_activity: after.activity, p_after_id: after.id }
          : {}),
      });
      if (error) throw mapError(error);
      const out = isRow(data) ? data : {};
      return {
        conversations: rows(out.conversations).filter(isConversationSummary).map(summary),
        next: cursor(out.next),
        total: typeof out.total === "number" ? out.total : null,
        retentionDays: typeof out.retentionDays === "number" ? out.retentionDays : null,
      };
    },

    async page(householdId, conversationId, { before, limit }) {
      const { data, error } = await rpc("sommelier_get_conversation_as_user", {
        p_household_id: householdId,
        p_conversation_id: conversationId,
        ...(before ? { p_skip: before } : {}),
        ...(limit ? { p_limit: limit } : {}),
      });
      if (error) throw mapError(error);
      const out = isRow(data) ? data : {};
      // Each question with its answer, in order. A question whose answer cannot be drawn is left out with it. An
      // `interactive` part that is no longer sound is taken off its answer; the answer (and the turn) stays.
      const messages: SavedSommelierMessage[] = [];
      for (const exchange of rows(out.messages)) {
        const q = isRow(exchange.question) ? exchange.question : {};
        const a = isRow(exchange.answer) ? exchange.answer : {};
        if (typeof q.id !== "string" || typeof q.text !== "string") continue;
        if (typeof a.id !== "string" || !isStoredAnswer(a.answer)) continue;
        const asked = text(q.createdAt);
        const answered = text(a.createdAt);
        messages.push({
          id: q.id,
          role: "user",
          text: q.text,
          ...(asked ? { createdAt: asked } : {}),
        });
        messages.push({
          id: a.id,
          role: "assistant",
          answer: withoutInvalidInteractive(a.answer),
          rating: isRating(a.rating) ? a.rating : null,
          ...(answered ? { createdAt: answered } : {}),
        });
      }
      return {
        conversation: summary(out.conversation),
        messages,
        nextBefore: typeof out.nextBefore === "number" ? out.nextBefore : null,
      };
    },

    async search(householdId, query, limit) {
      const { data, error } = await rpc("sommelier_search_conversations_as_user", {
        p_household_id: householdId,
        p_query: query,
        ...(limit ? { p_limit: limit } : {}),
      });
      if (error) throw mapError(error);
      const out: SommelierSearchResult[] = [];
      for (const r of rows(isRow(data) ? data.results : null)) {
        if (!isConversationSummary(r.conversation)) continue;
        const matchedIn =
          r.matchedIn === "title" || r.matchedIn === "question" || r.matchedIn === "answer"
            ? r.matchedIn
            : "title";
        out.push({
          conversation: summary(r.conversation),
          matchedIn,
          snippet: typeof r.snippet === "string" ? r.snippet : null,
        });
      }
      return out;
    },

    async begin(householdId, conversationId, key): Promise<HistoryBegin> {
      const { data, error } = await rpc("sommelier_begin_exchange_as_user", {
        p_household_id: householdId,
        p_conversation_id: conversationId as string,
        p_client_key: key,
      });
      if (error) throw mapError(error);
      const out = isRow(data) ? data : {};
      if (out.state === "busy" && typeof out.ticket === "string")
        return { state: "busy", ticket: out.ticket };
      if (out.state === "reserved" && typeof out.token === "string")
        return { state: "reserved", token: out.token };
      const replay = replayOf(out);
      if (replay) return replay;
      // Anything else: nothing is asked (a replay that cannot be drawn is not answered again either).
      throw new DomainError("INTERNAL", undefined, { retryable: true });
    },

    async watch(householdId, conversationId, key, ticket): Promise<HistoryWatch> {
      const { data, error } = await rpc("sommelier_await_exchange_as_user", {
        p_household_id: householdId,
        p_conversation_id: conversationId as string,
        p_client_key: key,
        p_ticket: ticket,
      });
      if (error) throw mapError(error);
      const out = isRow(data) ? data : {};
      if (out.state === "busy" || out.state === "gone") return { state: out.state };
      const replay = replayOf(out);
      if (replay) return replay;
      throw new DomainError("INTERNAL", undefined, { retryable: true });
    },

    async release(key, token) {
      const { error } = await rpc("sommelier_release_exchange_as_user", {
        p_client_key: key,
        p_token: token,
      });
      if (error) throw mapError(error);
    },

    // Read fresh (right before the sommelier is asked): the person's own membership row, and nobody else's.
    async member(householdId) {
      const db = createServiceClient();
      if (!db) throw new DomainError("INTERNAL");
      const { data, error } = await db
        .from("household_members")
        .select("user_id")
        .eq("household_id", householdId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data !== null;
    },

    async rename(householdId, conversationId, title) {
      const { data, error } = await rpc("sommelier_rename_conversation_as_user", {
        p_household_id: householdId,
        p_conversation_id: conversationId,
        p_title: title,
      });
      if (error) throw mapError(error);
      return summary(data);
    },

    async pin(householdId, conversationId, pinned) {
      const { data, error } = await rpc("sommelier_pin_conversation_as_user", {
        p_household_id: householdId,
        p_conversation_id: conversationId,
        p_pinned: pinned,
      });
      if (error) throw mapError(error);
      return summary(data);
    },

    async remove(householdId, conversationId) {
      const { error } = await rpc("sommelier_delete_conversation_as_user", {
        p_household_id: householdId,
        p_conversation_id: conversationId,
      });
      if (error) throw mapError(error);
    },

    async removeAll(householdId) {
      const { data, error } = await rpc("sommelier_delete_all_conversations_as_user", {
        p_household_id: householdId,
      });
      if (error) throw mapError(error);
      return typeof data === "number" ? data : 0;
    },
  };
}
