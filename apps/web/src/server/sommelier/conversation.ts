import "server-only";
import {
  DomainError,
  shownInConversation,
  sommelierQuestionKind,
  withoutInvalidInteractive,
  type AskSommelier,
  type RateSommelierAnswer,
  type SommelierAnswer,
  type SommelierConversationList,
  type SommelierConversationPage,
  type SommelierConversationSummary,
  type SommelierConversationView,
  type SommelierRating,
  type SommelierReply,
  type SommelierSearchResults,
  type UpdateSommelierConversation,
} from "@cellr/domain";
import type {
  ExchangeEntry,
  HistoryCursor,
  HistoryExchangeEntry,
  RecordedExchange,
  RecordedHistoryExchange,
  SommelierConversationRepository,
  SommelierHistoryRepository,
} from "./types";

/** The history (migration 0081): what the chat service needs for it. */
export interface SommelierHistoryDeps {
  /** Reads and changes as the signed-in person: the database decides what is theirs and alive. */
  repo: SommelierHistoryRepository;
  /** Keeps a question and its answer in a conversation of the history (service role, the verified person). */
  record: (entry: Omit<HistoryExchangeEntry, "userId">) => Promise<RecordedHistoryExchange | null>;
  /** One search, counted against the person's budget for searching. */
  spendSearch: () => Promise<void>;
  /** One change (rename, pin, delete), counted against the person's budget for changes. */
  spendChange: () => Promise<void>;
}

/**
 * The list's cursor as the screen holds it: the database's last row, unreadable on purpose (it is sent back as it
 * is). The moment in it keeps every digit the database gave.
 */
export const encodeHistoryCursor = (cursor: HistoryCursor) =>
  Buffer.from(JSON.stringify([cursor.pinned, cursor.activity, cursor.id])).toString("base64url");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function decodeHistoryCursor(value: string): HistoryCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (Array.isArray(parsed) && parsed.length === 3) {
      const [pinned, activity, id] = parsed as unknown[];
      if (
        typeof pinned === "boolean" &&
        typeof activity === "string" &&
        !Number.isNaN(Date.parse(activity)) &&
        typeof id === "string" &&
        UUID.test(id)
      )
        return { pinned, activity, id };
    }
  } catch {
    // not a cursor of ours
  }
  throw new DomainError("VALIDATION");
}

export interface SommelierChatDeps {
  /** The sommelier itself (unchanged): it answers; `observe.model` hears which model wrote an AI answer. */
  ask: (
    request: AskSommelier,
    observe: { model: (id: string) => void },
    context?: {
      /** The kept conversation's wines, read only when a question points back at one. */
      shown?: () => Promise<{ cards: string[]; asked: boolean } | null>;
    },
  ) => Promise<SommelierAnswer>;
  /** Reads, deletes and ratings as the signed-in person (row-level security). */
  repo: SommelierConversationRepository;
  /** Keeps a question and its answer (service role, for this request's verified person); null when it could not. */
  record: (entry: Omit<ExchangeEntry, "userId">) => Promise<RecordedExchange | null>;
  userId: string;
  householdId: () => Promise<string>;
  /**
   * The switch `sommelier_conversations`: with it the general chat keeps a history of conversations. Null or left
   * out: the one conversation of migration 0046, exactly as before, and every history method is NOT_FOUND.
   */
  history?: SommelierHistoryDeps | null;
}

/**
 * The general sommelier's conversation, kept for the person (migration 0046): the question and its answer are kept
 * after the answer is given, so nothing half-asked is ever kept, and a question sent again with the same id gets
 * the kept answer back without asking the model again. What the model hears is unchanged: the recent conversation
 * the screen sends. Keeping it can fail without the person losing the answer.
 */
export function createSommelierChatService(deps: SommelierChatDeps) {
  const history = deps.history ?? null;
  /** The history, or NOT_FOUND while the switch is off: its routes then do not exist. */
  const historyOn = () => {
    if (!history) throw new DomainError("NOT_FOUND");
    return history;
  };

  /**
   * A question in the history. The conversation it continues is checked BEFORE the sommelier is asked: a
   * conversation that is not the person's own live one in this household is NOT_FOUND and costs nothing. What the
   * model hears is unchanged (the recent turns the screen sends, from that conversation only); the server's own
   * look-back reads the conversation named, never another.
   */
  async function askInHistory(
    h: SommelierHistoryDeps,
    request: AskSommelier,
    questionId: string,
    householdId: string,
  ): Promise<SommelierReply> {
    // Already answered (a retry of a question that did reach us): the kept answer, no second call.
    const kept = await h.repo.findExchange(householdId, questionId).catch(() => null);
    if (kept)
      return {
        ...kept.answer,
        saved: {
          conversationId: kept.conversationId,
          messageId: kept.messageId,
          ...(kept.conversation ? { conversation: kept.conversation } : {}),
        },
      };

    const conversationId = request.conversationId ?? null;
    // Its newest exchanges: proof that it is theirs and alive, and the wines a follow-up may point back at.
    const open = conversationId
      ? await h.repo.page(householdId, conversationId, { limit: 10 })
      : null;
    let model: string | null = null;
    const shown = async () =>
      shownInConversation(
        open
          ? {
              id: open.conversation.id,
              lastActivityAt: open.conversation.lastActivityAt,
              messages: open.messages,
            }
          : null,
        request.messages,
      );
    const answer = await deps.ask(request, { model: (id) => (model = id) }, { shown });
    const question = request.messages.at(-1)!.text;
    const saved = await h
      .record({
        householdId,
        conversationId,
        questionId,
        question,
        answer,
        model: answer.source === "ai" ? model : null,
        questionKind: sommelierQuestionKind(question),
      })
      .catch(() => null);
    // Not kept (the conversation was deleted meanwhile, or the database step is missing): the answer is still given.
    if (!saved) return { ...answer, saved: null };
    const ref = {
      conversationId: saved.conversationId,
      messageId: saved.messageId,
      ...(saved.conversation ? { conversation: saved.conversation } : {}),
    };
    if (saved.replayed && saved.answer)
      return { ...withoutInvalidInteractive(saved.answer), saved: ref };
    return { ...answer, saved: ref };
  }

  return {
    async ask(request: AskSommelier): Promise<SommelierReply> {
      const questionId = request.questionId;
      // Tonight, or a caller that does not keep a conversation: the sommelier as it always was.
      if (!questionId || (request.mode ?? "chat") !== "chat")
        return deps.ask(request, { model: () => {} });

      // Without a household nothing is kept or brought back; the sommelier itself says what it can.
      const householdId = await deps.householdId().catch(() => null);
      if (!householdId) return { ...(await deps.ask(request, { model: () => {} })), saved: null };

      if (history) return askInHistory(history, request, questionId, householdId);

      // Already answered (a retry of a question that did reach us): the kept answer, no second call. Only from the
      // live conversation in this household (the database decides what is alive and theirs).
      const kept = await deps.repo.findExchange(householdId, questionId).catch(() => null);
      // An `interactive` part is checked wherever a kept answer is replayed: never unchecked data on the screen.
      if (kept)
        return {
          ...withoutInvalidInteractive(kept.answer),
          saved: { conversationId: kept.conversationId, messageId: kept.messageId },
        };

      let model: string | null = null;
      // "Hoeveel heb ik hiervan?": the wines this conversation is about, from the server's own kept copy (read as the
      // person, in this household), only when the question needs them. The sommelier checks every id against the
      // household's cellar.
      const shown = async () =>
        shownInConversation(await deps.repo.current(householdId), request.messages);
      const answer = await deps.ask(request, { model: (id) => (model = id) }, { shown });
      const question = request.messages.at(-1)!.text;
      const saved = await deps
        .record({
          householdId,
          questionId,
          question,
          answer,
          model: answer.source === "ai" ? model : null,
          questionKind: sommelierQuestionKind(question),
        })
        .catch(() => null);
      if (!saved) return { ...answer, saved: null };
      const ref = { conversationId: saved.conversationId, messageId: saved.messageId };
      // The same question reached us twice at once and the other one was kept first: that is the answer.
      if (saved.replayed && saved.answer)
        return { ...withoutInvalidInteractive(saved.answer), saved: ref };
      return { ...answer, saved: ref };
    },

    /**
     * The conversation to continue: the person's own, in their active household, used in the last 7 days. With the
     * history there is no such one conversation: a screen from before the switch finds nothing to continue.
     */
    async current(): Promise<SommelierConversationView> {
      if (history) return { conversation: null };
      return { conversation: await deps.repo.current(await deps.householdId()) };
    },

    /**
     * "New conversation": the kept one is deleted, so its words are never sent to the model again. With the history
     * a new conversation deletes nothing (a screen from before the switch asking for this changes nothing).
     */
    async clear(): Promise<void> {
      if (history) return;
      await deps.repo.clear(deps.userId);
    },

    // ---- The history (switch `sommelier_conversations`). None of these can reach the sommelier or a model. ----

    /** A page of the history: pinned first, then by last question. */
    async conversations(query: {
      cursor?: string | undefined;
      limit?: number | undefined;
    }): Promise<SommelierConversationList> {
      const h = historyOn();
      const page = await h.repo.list(await deps.householdId(), {
        limit: query.limit,
        after: query.cursor ? decodeHistoryCursor(query.cursor) : undefined,
      });
      return {
        conversations: page.conversations,
        next: page.next ? encodeHistoryCursor(page.next) : null,
        total: page.total,
        retentionDays: page.retentionDays,
      };
    },

    /** One conversation with a page of its messages. Reads only: nothing is asked again. */
    async conversation(
      conversationId: string,
      query: { before?: number | undefined; limit?: number | undefined },
    ): Promise<SommelierConversationPage> {
      return historyOn().repo.page(await deps.householdId(), conversationId, query);
    },

    /** The person's own titles, questions and answers. */
    async search(query: string, limit?: number): Promise<SommelierSearchResults> {
      const h = historyOn();
      await h.spendSearch();
      return { results: await h.repo.search(await deps.householdId(), query, limit) };
    },

    /** A new title, pinned or not, or both. The conversation as it now stands. */
    async update(
      conversationId: string,
      change: UpdateSommelierConversation,
    ): Promise<SommelierConversationSummary> {
      const h = historyOn();
      await h.spendChange();
      const householdId = await deps.householdId();
      let result: SommelierConversationSummary | null = null;
      if (change.title !== undefined)
        result = await h.repo.rename(householdId, conversationId, change.title);
      if (change.pinned !== undefined)
        result = await h.repo.pin(householdId, conversationId, change.pinned);
      if (!result) throw new DomainError("VALIDATION");
      return result;
    },

    /** Deletes one conversation. The same answer whether or not there was one: asking twice is not an error. */
    async remove(conversationId: string): Promise<void> {
      const h = historyOn();
      await h.spendChange();
      await h.repo.remove(conversationId);
    },

    /** Deletes every conversation the person has in their active household. */
    async removeAll(): Promise<{ deleted: number }> {
      const h = historyOn();
      await h.spendChange();
      return { deleted: await h.repo.removeAll(await deps.householdId()) };
    },

    async rate(input: RateSommelierAnswer): Promise<{ rating: SommelierRating | null }> {
      return { rating: await deps.repo.rate(input.messageId, input.rating) };
    },
  };
}

export type SommelierChatService = ReturnType<typeof createSommelierChatService>;
