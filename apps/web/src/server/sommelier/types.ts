import "server-only";
import type {
  SavedSommelierConversation,
  SommelierAnswer,
  SommelierConversationPage,
  SommelierConversationSummary,
  SommelierQuestionKind,
  SommelierRating,
  SommelierSearchResult,
} from "@cellr/domain";

/** A question and its answer as the server keeps them (written with the service role, for the verified person). */
export interface ExchangeEntry {
  userId: string;
  householdId: string;
  questionId: string;
  question: string;
  answer: SommelierAnswer;
  /** The model that wrote an AI answer; null for a plain one. */
  model: string | null;
  questionKind: SommelierQuestionKind;
}

export interface RecordedExchange {
  conversationId: string;
  messageId: string;
  /** The question was already kept (sent twice): `answer` is the one kept the first time. */
  replayed: boolean;
  answer: SommelierAnswer | null;
}

/** Everything read as the signed-in person: row-level security decides what is theirs and still alive. */
export interface SommelierConversationRepository {
  /** Their conversation in this household; null when there is none (or before the 0046 database step). */
  current(householdId: string): Promise<SavedSommelierConversation | null>;
  /**
   * A question of theirs already answered and kept in their live conversation in this household, with its answer;
   * null otherwise (never from an expired conversation, another household, or one they deleted or left).
   */
  findExchange(
    householdId: string,
    questionId: string,
  ): Promise<{ conversationId: string; messageId: string; answer: SommelierAnswer } | null>;
  /** Deletes their conversation (its messages go with it; ratings stay). */
  clear(userId: string): Promise<void>;
  /** Rates one of their answers (null takes the rating back); the rating as it now stands. */
  rate(messageId: string, rating: SommelierRating | null): Promise<SommelierRating | null>;
}

// ---- The history (migration 0084, switch `sommelier_conversations`) ------------------------------------------------

/** A question and its answer for the history: `conversationId` null begins a new conversation. */
export interface HistoryExchangeEntry extends ExchangeEntry {
  conversationId: string | null;
  /** The token sommelier_begin_exchange gave for this question: without it (or once it is gone) nothing is kept. */
  reservation: string;
}

/** A question already answered and kept in the conversation named: that answer, nothing asked. */
export interface HistoryReplay {
  state: "replay";
  conversationId: string;
  messageId: string;
  answer: SommelierAnswer;
  conversation: SommelierConversationSummary | null;
}

/**
 * What the database says before the sommelier is asked (sommelier_begin_exchange): the kept answer of a question
 * sent again; "busy" while another request answers the same question (wait with its ticket, never by reserving
 * again); or a reservation to ask and keep with.
 */
export type HistoryBegin =
  HistoryReplay | { state: "busy"; ticket: string } | { state: "reserved"; token: string };

/**
 * A look at a question another request holds (sommelier_await_exchange, reads only): answered meanwhile; still
 * being answered by that same request; or gone (given back, deleted with its conversation or by "delete all",
 * expired): the waiting request ends without asking.
 */
export type HistoryWatch = HistoryReplay | { state: "busy" } | { state: "gone" };

export interface RecordedHistoryExchange extends RecordedExchange {
  /** The conversation as it now stands (its title, its last use). */
  conversation: SommelierConversationSummary | null;
}
/**
 * Keeping refused because the person no longer belongs to the household (they left, or were removed, while the
 * sommelier was answering): unlike a failure to store, the answer is then not given either.
 */
export const NOT_A_MEMBER = "not_a_member" as const;

/** A page of the history's list: `after` is the last row of the page before, as the database gave it. */
export interface HistoryCursor {
  pinned: boolean;
  activity: string;
  id: string;
}

/**
 * The history, read and changed as the signed-in person through the database's own functions: each takes the person
 * from the session, checks the household and decides what is theirs and still alive. An id that is not theirs is
 * NOT_FOUND, like one that does not exist.
 */
export interface SommelierHistoryRepository {
  list(
    householdId: string,
    page: { limit?: number | undefined; after?: HistoryCursor | undefined },
  ): Promise<{
    conversations: SommelierConversationSummary[];
    next: HistoryCursor | null;
    total: number | null;
    retentionDays: number | null;
  }>;
  page(
    householdId: string,
    conversationId: string,
    page: { before?: number | undefined; limit?: number | undefined },
  ): Promise<Omit<SommelierConversationPage, "householdId">>;
  /** Whether the person belongs to the household right now: read fresh, never from what the request read before. */
  member(householdId: string): Promise<boolean>;
  search(householdId: string, query: string, limit?: number): Promise<SommelierSearchResult[]>;
  /**
   * Before the sommelier is asked: the question's key is answered once. A conversation named that is not theirs and
   * alive here is NOT_FOUND; a key already used for another conversation is CONFLICT.
   */
  begin(householdId: string, conversationId: string | null, key: string): Promise<HistoryBegin>;
  /** Looks at a question another request holds (begin said busy), by its ticket. Never reserves. */
  watch(
    householdId: string,
    conversationId: string | null,
    key: string,
    ticket: string,
  ): Promise<HistoryWatch>;
  /** Gives a reservation back (the sommelier could not answer), so a retry need not wait for it. */
  release(key: string, token: string): Promise<void>;
  rename(
    householdId: string,
    conversationId: string,
    title: string,
  ): Promise<SommelierConversationSummary>;
  pin(
    householdId: string,
    conversationId: string,
    pinned: boolean,
  ): Promise<SommelierConversationSummary>;
  /** Deletes one conversation in that household; silent when there was nothing (of theirs) to delete. */
  remove(householdId: string, conversationId: string): Promise<void>;
  /** Deletes every conversation they have in this household; how many went. */
  removeAll(householdId: string): Promise<number>;
}
