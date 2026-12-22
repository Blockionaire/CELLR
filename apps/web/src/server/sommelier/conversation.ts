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
  HistoryReplay,
  HistoryWatch,
  RecordedExchange,
  RecordedHistoryExchange,
  SommelierConversationRepository,
  SommelierHistoryRepository,
} from "./types";

/** The history (migration 0084): what the chat service needs for it. */
export interface SommelierHistoryDeps {
  /** Reads and changes as the signed-in person: the database decides what is theirs and alive. */
  repo: SommelierHistoryRepository;
  /** Keeps a question and its answer in a conversation of the history (service role, the verified person). */
  record: (entry: Omit<HistoryExchangeEntry, "userId">) => Promise<RecordedHistoryExchange | null>;
  /** One read (a page of the list, a conversation), counted against the person's budget for reading. */
  spendRead: () => Promise<void>;
  /** One search, counted against the person's budget for searching. */
  spendSearch: () => Promise<void>;
  /** One question kept (or looked up to be kept), counted before anything is asked or read for it. */
  spendKeep: () => Promise<void>;
  /** One change (rename, pin, delete), counted against the person's budget for changes. */
  spendChange: () => Promise<void>;
  /** Whether the person still belongs to this household (a delete named one that is not the active one). */
  belongsTo: (householdId: string) => Promise<boolean>;
  /** Waits between two looks at a question another request is answering (tests: no real waiting). */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * A question being answered by another request: looked at (never reserved again) this often, this many times, then
 * CONFLICT.
 */
const BUSY_WAIT_MS = 1000;
const BUSY_WAITS = 15;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The list's cursor as the screen holds it: the database's last row, unreadable on purpose (it is sent back as it
 * is). The moment in it keeps every digit the database gave.
 */
export const encodeHistoryCursor = (cursor: HistoryCursor) =>
  Buffer.from(JSON.stringify([cursor.pinned, cursor.activity, cursor.id])).toString("base64url");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The conversation a question continues, with the history on: an id, or none (null or left out) for a new one;
 * anything else is VALIDATION. With the history off the field is never read (main ignored it).
 */
function conversationIdOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" && UUID.test(value)) return value;
  throw new DomainError("VALIDATION");
}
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
   * A question in the history. Before anything is read or asked: one of the person's budget for keeping questions,
   * then the database takes the question's key (sommelier_begin_exchange). A question already answered in the
   * conversation named is that answer, with nothing asked; one being answered by another request right now is
   * waited for by looking only (sommelier_await_exchange): if that request's reservation goes meanwhile (it failed,
   * or its conversation or the whole history was deleted) the waiting one ends without asking, so a delete is never
   * undone by a question that was waiting. A conversation that is not the person's own live one in this household is
   * NOT_FOUND, and a key used for another conversation CONFLICT, both before the sommelier is asked. What the model
   * hears is unchanged (the recent turns the screen sends, from that conversation only); the server's own look-back
   * reads the conversation named, never another. Whenever the answer is not kept (the sommelier failed, or keeping it
   * was refused or failed), the reservation is given back, so a retry need not wait.
   */
  async function askInHistory(
    h: SommelierHistoryDeps,
    request: AskSommelier,
    questionId: string,
    householdId: string,
  ): Promise<SommelierReply> {
    const conversationId = conversationIdOf(request.conversationId);
    await h.spendKeep();
    const begun = await h.repo.begin(householdId, conversationId, questionId);
    if (begun.state === "busy") {
      let seen: HistoryWatch = { state: "busy" };
      for (let i = 0; seen.state === "busy" && i < BUSY_WAITS; i++) {
        await (h.sleep ?? wait)(BUSY_WAIT_MS);
        seen = await h.repo.watch(householdId, conversationId, questionId, begun.ticket);
      }
      if (seen.state === "busy")
        throw new DomainError(
          "CONFLICT",
          "That question is still being answered. Try again in a moment.",
          { retryable: true },
        );
      if (seen.state === "gone")
        throw new DomainError("CONFLICT", "That question was not answered. Ask it again.", {
          retryable: true,
        });
      return replyOf(seen);
    }
    // Already answered (a retry of a question that did reach us): the kept answer, no second call.
    if (begun.state === "replay") return replyOf(begun);
    const reservation = begun.token;

    let model: string | null = null;
    let answer: SommelierAnswer;
    try {
      // Its newest exchanges: the wines a follow-up may point back at (and, again, proof that it is theirs).
      const open = conversationId
        ? await h.repo.page(householdId, conversationId, { limit: 10 })
        : null;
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
      answer = await deps.ask(request, { model: (id) => (model = id) }, { shown });
    } catch (error) {
      await h.repo.release(questionId, reservation).catch(() => {});
      throw error;
    }
    const question = request.messages.at(-1)!.text;
    const saved = await h
      .record({
        householdId,
        conversationId,
        questionId,
        reservation,
        question,
        answer,
        model: answer.source === "ai" ? model : null,
        questionKind: sommelierQuestionKind(question),
      })
      .catch(() => null);
    if (!saved) {
      // Not kept (refused, the conversation deleted meanwhile, the database step missing, or the call failed): the
      // answer is still given, and the key is given back, so a retry is not held up for the reservation's two
      // minutes. (When the answer was kept after all, the reservation went with it and this changes nothing.)
      await h.repo.release(questionId, reservation).catch(() => {});
      return { ...answer, saved: null };
    }
    const ref = {
      conversationId: saved.conversationId,
      messageId: saved.messageId,
      ...(saved.conversation ? { conversation: saved.conversation } : {}),
    };
    if (saved.replayed && saved.answer)
      return { ...withoutInvalidInteractive(saved.answer), saved: ref };
    return { ...answer, saved: ref };
  }

  /** A kept answer as the reply: nothing asked, nothing paid. */
  function replyOf(kept: HistoryReplay): SommelierReply {
    return {
      ...kept.answer,
      saved: {
        conversationId: kept.conversationId,
        messageId: kept.messageId,
        ...(kept.conversation ? { conversation: kept.conversation } : {}),
      },
    };
  }

  /**
   * The household a delete was confirmed in (it is sent with the delete): the active one; or one the person no longer
   * belongs to, to erase what they kept there. One they belong to that is not the active one is a screen of before a
   * switch of household: CONFLICT, and nothing is deleted.
   */
  async function confirmedHousehold(h: SommelierHistoryDeps, confirmed: string): Promise<string> {
    const active = await deps.householdId().catch(() => null);
    if (confirmed === active) return confirmed;
    if (await h.belongsTo(confirmed))
      throw new DomainError(
        "CONFLICT",
        "You switched household since. Look at the list again before you delete.",
      );
    return confirmed;
  }

  return {
    /** NOT_FOUND unless the history is on: its routes ask this first, before they read the request. */
    requireHistory(): void {
      historyOn();
    },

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
      await h.spendRead();
      const householdId = await deps.householdId();
      const page = await h.repo.list(householdId, {
        limit: query.limit,
        after: query.cursor ? decodeHistoryCursor(query.cursor) : undefined,
      });
      return {
        householdId,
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
      const h = historyOn();
      await h.spendRead();
      return h.repo.page(await deps.householdId(), conversationId, query);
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

    /**
     * Deletes one conversation, in the household the delete was confirmed in. The same answer whether or not there
     * was one: asking twice is not an error.
     */
    async remove(conversationId: string, householdId: string): Promise<void> {
      const h = historyOn();
      await h.spendChange();
      await h.repo.remove(await confirmedHousehold(h, householdId), conversationId);
    },

    /** Deletes every conversation the person has in the household the delete was confirmed in. */
    async removeAll(householdId: string): Promise<{ deleted: number }> {
      const h = historyOn();
      await h.spendChange();
      return { deleted: await h.repo.removeAll(await confirmedHousehold(h, householdId)) };
    },

    async rate(input: RateSommelierAnswer): Promise<{ rating: SommelierRating | null }> {
      return { rating: await deps.repo.rate(input.messageId, input.rating) };
    },
  };
}

export type SommelierChatService = ReturnType<typeof createSommelierChatService>;
