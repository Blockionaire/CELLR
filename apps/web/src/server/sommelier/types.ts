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

// ---- The history (migration 0081, switch `sommelier_conversations`) ------------------------------------------------

/** A question and its answer for the history: `conversationId` null begins a new conversation. */
export interface HistoryExchangeEntry extends ExchangeEntry {
  conversationId: string | null;
}

export interface RecordedHistoryExchange extends RecordedExchange {
  /** The conversation as it now stands (its title, its last use). */
  conversation: SommelierConversationSummary | null;
}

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
  ): Promise<SommelierConversationPage>;
  search(householdId: string, query: string, limit?: number): Promise<SommelierSearchResult[]>;
  /** A question of theirs already answered and kept in a live conversation in this household; null otherwise. */
  findExchange(
    householdId: string,
    questionId: string,
  ): Promise<{
    conversationId: string;
    messageId: string;
    answer: SommelierAnswer;
    conversation: SommelierConversationSummary | null;
  } | null>;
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
  /** Deletes one conversation; silent when there was nothing (of theirs) to delete. */
  remove(conversationId: string): Promise<void>;
  /** Deletes every conversation they have in this household; how many went. */
  removeAll(householdId: string): Promise<number>;
}
