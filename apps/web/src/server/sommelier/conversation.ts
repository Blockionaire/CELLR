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
  type DeleteSommelierConversation,
  type SearchSommelierConversations,
  type UpdateSommelierConversation,
} from "@cellr/domain";
import { logError } from "@/server/log";
import { NOT_A_MEMBER } from "./types";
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
  /**
   * Keeps a question and its answer in a conversation of the history (service role, the verified person). Null when
   * it could not be stored; NOT_A_MEMBER when the person no longer belongs to the household.
   */
  record: (
    entry: Omit<HistoryExchangeEntry, "userId">,
  ) => Promise<RecordedHistoryExchange | typeof NOT_A_MEMBER | null>;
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
  /** The clock the wait is measured by (tests: a clock of their own). */
  now?: () => number;
}

/**
 * A question being answered by another request is looked at (never reserved again) after 250 ms, 500 ms, then every
 * second, for at most 15 seconds of waiting in all, measured on the clock (slow looks count too); then CONFLICT.
 */
const BUSY_WAIT_MS = [250, 500, 1000] as const;
const BUSY_WAIT_TOTAL_MS = 15_000;
const busyDelay = (look: number) => BUSY_WAIT_MS[Math.min(look, BUSY_WAIT_MS.length - 1)]!;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The household the screen showed is not the person's active one (switched elsewhere): nothing happens. */
const otherHousehold = () =>
  new DomainError("CONFLICT", "Your household changed since this was shown. It is shown again.");
const notAMember = () =>
  new DomainError("FORBIDDEN", "You are no longer a member of this household. Nothing was kept.");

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
/** The household a question's screen shows, with the history on: required, an id. */
function expectedHouseholdOf(value: unknown): string {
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
    const release = (reservation: string, step: "unanswered" | "not_kept") =>
      h.repo.release(questionId, reservation).catch((error: unknown) =>
        // Ids and words stay out of the log: which step, and the database's code.
        logError("sommelier_release_failed", error, { step }),
      );
    if (begun.state === "busy") {
      const now = h.now ?? Date.now;
      const started = now();
      let seen: HistoryWatch = { state: "busy" };
      for (
        let look = 0;
        seen.state === "busy" && now() - started + busyDelay(look) <= BUSY_WAIT_TOTAL_MS;
        look++
      ) {
        await (h.sleep ?? wait)(busyDelay(look));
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
      return replyOf(seen, householdId);
    }
    // Already answered (a retry of a question that did reach us): the kept answer, no second call.
    if (begun.state === "replay") return replyOf(begun, householdId);
    const reservation = begun.token;

    let model: string | null = null;
    let answer: SommelierAnswer;
    try {
      // Its newest exchanges: the wines a follow-up may point back at (and, again, proof that it is theirs).
      const open = conversationId
        ? await h.repo.page(householdId, conversationId, { limit: 10 })
        : null;
      // Still a member, read fresh right before the sommelier is asked: someone removed meanwhile is not answered.
      if (!(await h.repo.member(householdId))) throw notAMember();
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
      await release(reservation, "unanswered");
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
    if (saved === NOT_A_MEMBER) {
      // They left the household (or were removed) while the sommelier was answering: what was asked there is not
      // given to them, nor kept.
      await release(reservation, "not_kept");
      throw notAMember();
    }
    if (!saved) {
      // Not kept (refused, the conversation deleted meanwhile, the database step missing, or the call failed): the
      // answer is still given, and the key is given back, so a retry is not held up for the reservation's two
      // minutes. (When the answer was kept after all, the reservation went with it and this changes nothing.)
      await release(reservation, "not_kept");
      return { ...answer, saved: null };
    }
    const ref = {
      conversationId: saved.conversationId,
      messageId: saved.messageId,
      householdId,
      ...(saved.conversation ? { conversation: saved.conversation } : {}),
    };
    if (saved.replayed && saved.answer)
      return { ...withoutInvalidInteractive(saved.answer), saved: ref };
    return { ...answer, saved: ref };
  }

  /** A kept answer as the reply: nothing asked, nothing paid. */
  function replyOf(kept: HistoryReplay, householdId: string): SommelierReply {
    return {
      ...kept.answer,
      saved: {
        conversationId: kept.conversationId,
        messageId: kept.messageId,
        householdId,
        ...(kept.conversation ? { conversation: kept.conversation } : {}),
      },
    };
  }

  /** The person's active household, which must be the one the screen shows when it says one. */
  async function shownHousehold(expected: string | undefined): Promise<string> {
    const active = await deps.householdId();
    if (expected !== undefined && expected !== active) throw otherHousehold();
    return active;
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

      if (history) {
        // The household the screen shows must be the active one, before anything is spent, asked or kept: a draft of
        // before a switch of household elsewhere never begins a conversation in the other one.
        if (expectedHouseholdOf(request.householdId) !== householdId) throw otherHousehold();
        return askInHistory(history, request, questionId, householdId);
      }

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
      householdId?: string | undefined;
    }): Promise<SommelierConversationList> {
      const h = historyOn();
      await h.spendRead();
      // A later page is asked for the household of the first: one of another is never added to it.
      const householdId = await shownHousehold(query.householdId);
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
      query: {
        before?: number | undefined;
        limit?: number | undefined;
        householdId?: string | undefined;
      },
    ): Promise<SommelierConversationPage> {
      const h = historyOn();
      await h.spendRead();
      const householdId = await shownHousehold(query.householdId);
      const { before, limit } = query;
      return {
        householdId,
        ...(await h.repo.page(householdId, conversationId, { before, limit })),
      };
    },

    /** The person's own titles, questions and answers, in the household the screen shows. */
    async search(query: SearchSommelierConversations): Promise<SommelierSearchResults> {
      const h = historyOn();
      await h.spendSearch();
      const householdId = await shownHousehold(query.householdId);
      return { householdId, results: await h.repo.search(householdId, query.q, query.limit) };
    },

    /**
     * A new title, or pinned or not (one change per request), in the household the screen shows. The conversation as
     * it now stands.
     */
    async update(
      conversationId: string,
      change: UpdateSommelierConversation,
    ): Promise<SommelierConversationSummary> {
      const h = historyOn();
      await h.spendChange();
      const householdId = await shownHousehold(change.householdId);
      if (change.title !== undefined && change.pinned === undefined)
        return h.repo.rename(householdId, conversationId, change.title);
      if (change.pinned !== undefined && change.title === undefined)
        return h.repo.pin(householdId, conversationId, change.pinned);
      throw new DomainError("VALIDATION");
    },

    /**
     * Deletes one conversation, in the household the delete was confirmed in. The same answer whether or not there
     * was one: asking twice is not an error.
     */
    async remove(conversationId: string, confirmed: DeleteSommelierConversation): Promise<void> {
      const h = historyOn();
      await h.spendChange();
      await h.repo.remove(await confirmedHousehold(h, confirmed.householdId), conversationId);
    },

    /**
     * Deletes every conversation the person has in the household the delete was confirmed in, at that moment (one
     * asked on another device since the screen was drawn included).
     */
    async removeAll(confirmed: DeleteSommelierConversation): Promise<{ deleted: number }> {
      const h = historyOn();
      await h.spendChange();
      return {
        deleted: await h.repo.removeAll(await confirmedHousehold(h, confirmed.householdId)),
      };
    },

    async rate(input: RateSommelierAnswer): Promise<{ rating: SommelierRating | null }> {
      return { rating: await deps.repo.rate(input.messageId, input.rating) };
    },
  };
}

export type SommelierChatService = ReturnType<typeof createSommelierChatService>;
