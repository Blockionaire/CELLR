import { z } from "zod";
import { cellarQuestionKind, isCellarQuestion } from "./cellar-facts";
import { readPlan } from "./sommelier-plan";
import { detectIntent, type ChatMessage, type SommelierAnswer } from "./sommelier";
import { AnswerCheckSchema, PriceBandSchema } from "./sommelier-check";
import { readAnnotations } from "./sommelier-annotate";
import { QuantityAdviceSchema } from "./sommelier-quantities";
import { ServingCheckSchema } from "./sommelier-serving-claims";
import { MenuAdviceSchema } from "./sommelier-menu";
import { StockAdviceSchema } from "./sommelier-stock";

/**
 * THE SOMMELIER'S MEMORY. The general sommelier keeps one conversation per person: it is there again after the
 * person looked at a wine, closed the app, or came back the next day, and it is gone 7 days after it was last used
 * or as soon as they start a new one (migration 0046 holds the rules). Each answer in it can be rated, once per
 * person, as useful or not: for the quality of the sommelier, never to change what it says.
 *
 * Tonight's pairing conversation is not kept: it is about this evening.
 */

// ---- What kind of question it was (for the quality numbers) ---------------------------------------------------

export const SOMMELIER_QUESTION_KINDS = [
  "cellar_location",
  "cellar_quantity",
  "cellar_selection",
  "pairing",
  "occasion",
  "general",
] as const;
export type SommelierQuestionKind = (typeof SOMMELIER_QUESTION_KINDS)[number];

/**
 * The kind of question, told apart the way the sommelier itself tells them apart: a question about the cellar
 * (where, how many, which), a dish to pair, an evening, or anything else.
 */
export function sommelierQuestionKind(question: string): SommelierQuestionKind {
  if (isCellarQuestion(question)) return `cellar_${cellarQuestionKind(question)}`;
  const { dish, occasion } = detectIntent(question);
  if (dish !== null) return "pairing";
  if (occasion !== "anything") return "occasion";
  return "general";
}

// ---- Rating an answer -----------------------------------------------------------------------------------------

export const SOMMELIER_RATINGS = ["positive", "negative"] as const;
export type SommelierRating = (typeof SOMMELIER_RATINGS)[number];

/** PUT /sommelier/feedback: a rating for one of the person's own answers; null takes it back. */
export const RateSommelierAnswerSchema = z.object({
  messageId: z.uuid(),
  rating: z.enum(SOMMELIER_RATINGS).nullable(),
});
export type RateSommelierAnswer = z.infer<typeof RateSommelierAnswerSchema>;

// ---- The kept conversation ------------------------------------------------------------------------------------

/** Where an answer is kept: the conversation and the answer's own id (what a rating is for). */
export interface SavedAnswerRef {
  conversationId: string;
  messageId: string;
}

/**
 * The sommelier's answer as POST /sommelier returns it. Asked with a `questionId` in the general chat, `saved`
 * says where it is kept, or is null when it could not be (it is then shown, but not there next time).
 */
export type SommelierReply = SommelierAnswer & {
  saved?:
    | (SavedAnswerRef & {
        conversation?: SommelierConversationSummary;
        /** The history: the household it was kept in (the screen drops an answer of another one). */
        householdId?: string;
      })
    | null;
};

export type SavedSommelierMessage =
  | { id: string; role: "user"; text: string; createdAt?: string }
  | {
      id: string;
      role: "assistant";
      answer: SommelierAnswer;
      rating: SommelierRating | null;
      /** When it was answered (ISO): its cards and counts are a picture of that moment. The history only. */
      createdAt?: string;
    };

export interface SavedSommelierConversation {
  id: string;
  /** When its last question was asked (ISO): it is gone SOMMELIER_CONVERSATION_DAYS after that. */
  lastActivityAt: string;
  /** Oldest first: each question followed by its answer. */
  messages: SavedSommelierMessage[];
}

/** A kept conversation lives this long after its last question (the database enforces it: migration 0046). */
export const SOMMELIER_CONVERSATION_DAYS = 7;

/** GET /sommelier/conversation: the person's conversation, or null when there is none to continue. */
export interface SommelierConversationView {
  conversation: SavedSommelierConversation | null;
}

// ---- The history (migration 0084, switch `sommelier_conversations`) ------------------------------------------------

export const SOMMELIER_TITLE_MAX = 80;
export const SOMMELIER_SEARCH_MIN = 2;
export const SOMMELIER_SEARCH_MAX = 100;

/** One conversation of the history, as a list shows it. Never holds a message. */
export interface SommelierConversationSummary {
  id: string;
  title: string;
  /** "auto": derived from the first question. "manual": the person's own, never derived again. */
  titleSource: "auto" | "manual";
  pinned: boolean;
  createdAt: string;
  /** When its last question was asked (ISO): what the history is sorted by. */
  lastActivityAt: string;
}

/** GET /sommelier/conversations: a page of the history, pinned first, then newest first. */
export interface SommelierConversationList {
  /**
   * The household this page was read in (the person's active one at that moment). A delete from this screen sends it
   * back, so it acts on what the person saw: after a switch of household the server refuses it (409).
   */
  householdId: string;
  conversations: SommelierConversationSummary[];
  /** The cursor of the next page; null at the end. Opaque: send it back as it is. */
  next: string | null;
  /** How many conversations there are in all (first page only). */
  total: number | null;
  /** A conversation is deleted this many days after its last question; null: kept until the person deletes it. */
  retentionDays: number | null;
}

/** GET /sommelier/conversations/[id]: a conversation and a page of its messages (oldest first). */
export interface SommelierConversationPage {
  /** The household it was read in: the screen drops a page of another one than it shows. */
  householdId: string;
  conversation: SommelierConversationSummary;
  messages: SavedSommelierMessage[];
  /** Send as `before` for the page of older messages; null when these are the oldest. */
  nextBefore: number | null;
}

/** POST /sommelier/conversations/search: where the words were found. */
export interface SommelierSearchResult {
  conversation: SommelierConversationSummary;
  matchedIn: "title" | "question" | "answer";
  /** A few words around the match in a question or an answer; null for a title. */
  snippet: string | null;
}
export interface SommelierSearchResults {
  /** The household it was searched in: the screen drops results of another one than it shows. */
  householdId: string;
  results: SommelierSearchResult[];
}

const intParam = (min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).optional().catch(undefined);

/**
 * The household the screen shows, sent with every read and change of the history: the server refuses (409) a
 * request whose screen shows another household than the person's active one, before it reads or changes anything.
 * Optional on a read (a first page the screen asks for without one yet); the answer always says its household.
 */
const expectedHousehold = z.uuid();

export const ListSommelierConversationsSchema = z.object({
  cursor: z.string().min(1).max(400).optional(),
  limit: intParam(1, 50),
  householdId: expectedHousehold.optional(),
});
/** POST /sommelier/conversations/search: the words in the body, never in an address that is logged. */
export const SearchSommelierConversationsSchema = z.object({
  q: z.string().trim().min(SOMMELIER_SEARCH_MIN).max(SOMMELIER_SEARCH_MAX),
  limit: z.number().int().min(1).max(50).optional(),
  householdId: expectedHousehold,
});
export type SearchSommelierConversations = z.infer<typeof SearchSommelierConversationsSchema>;
/** A conversation holds at most 100 exchanges, so a page never starts further back than that. */
export const SOMMELIER_PAGE_BEFORE_MAX = 100;
export const SommelierConversationPageSchema = z.object({
  before: z.coerce.number().int().positive().max(SOMMELIER_PAGE_BEFORE_MAX).optional(),
  limit: intParam(1, 50),
  householdId: expectedHousehold.optional(),
});
/** PATCH /sommelier/conversations/[id]: a new title, or pinned or not; one of the two per request. */
export const UpdateSommelierConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(SOMMELIER_TITLE_MAX).optional(),
    pinned: z.boolean().optional(),
    householdId: expectedHousehold,
  })
  .refine((v) => (v.title !== undefined) !== (v.pinned !== undefined));
export type UpdateSommelierConversation = z.infer<typeof UpdateSommelierConversationSchema>;
/**
 * DELETE /sommelier/conversations/[id]: the person and the household the screen showed it in. The server deletes it
 * there only if that is the active household (or one the person has left); one they belong to but switched away from
 * is refused.
 */
export const DeleteSommelierConversationSchema = z.object({
  householdId: z.uuid(),
});
export type DeleteSommelierConversation = z.infer<typeof DeleteSommelierConversationSchema>;
/**
 * DELETE /sommelier/conversations: every conversation in the household the screen showed goes, at the moment the
 * request arrives (one asked on another device since the screen was drawn included), so the request has to say so in
 * words, and name that household and person (checked as for one conversation).
 */
export const DeleteAllSommelierConversationsSchema = z.object({
  confirm: z.literal("delete-all"),
  householdId: z.uuid(),
});

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

/** A conversation as the database functions return it; anything else is not shown. */
export function isConversationSummary(value: unknown): value is SommelierConversationSummary {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.id === "string" &&
    typeof c.title === "string" &&
    (c.titleSource === "auto" || c.titleSource === "manual") &&
    typeof c.pinned === "boolean" &&
    isIso(c.createdAt) &&
    isIso(c.lastActivityAt)
  );
}

/** A kept answer still has the shape the screen draws (anything else is left out rather than drawn wrongly). */
export function isStoredAnswer(value: unknown): value is SommelierAnswer {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    (a.source === "ai" || a.source === "basic") &&
    Array.isArray(a.bottles) &&
    (a.text === null || typeof a.text === "string") &&
    (a.basic === null || typeof a.basic === "string") &&
    // A kept plan is drawn as it is (links included), so it must be one; anything else is not drawn.
    (a.plan === undefined || a.plan === null || readPlan(a.plan) !== null) &&
    (a.otherBottles === undefined || Array.isArray(a.otherBottles)) &&
    // The check's codes decide which sentence is drawn, and a band is drawn as a price range: both must be sound.
    (a.check === undefined || AnswerCheckSchema.safeParse(a.check).success) &&
    (!Array.isArray(a.buy) ||
      a.buy.every(
        (b: unknown) =>
          typeof b !== "object" ||
          b === null ||
          !("priceBand" in b) ||
          PriceBandSchema.safeParse(b.priceBand).success,
      )) &&
    // The V1+ parts' facts are drawn as kept, so they must still be what the screen draws.
    (a.annotations === undefined || readAnnotations(a.annotations) !== null) &&
    (a.servingCheck === undefined || ServingCheckSchema.safeParse(a.servingCheck).success) &&
    (a.quantity === undefined ||
      a.quantity === null ||
      QuantityAdviceSchema.safeParse(a.quantity).success) &&
    // A kept menu is drawn course by course, so it must still be one.
    (a.menu === undefined || a.menu === null || MenuAdviceSchema.safeParse(a.menu).success) &&
    (a.stock === undefined || a.stock === null || StockAdviceSchema.safeParse(a.stock).success)
  );
}

// ---- What the conversation was about --------------------------------------------------------------------------

/** The wines an answer showed as cards (its menu's wines are among them). */
const cardsOf = (answer: SommelierAnswer) => [
  ...new Set([...answer.bottles.map((b) => b.vintageId), ...(answer.stock?.candidates ?? [])]),
];

/**
 * The wines the conversation is about, from the server's own kept copy: the cards of the latest kept answer that had
 * any, among the answers the screen still sends (`messages`, the question being asked last). Only when the kept
 * copy is the conversation being continued: its latest question must be the person's previous question in
 * `messages` (keeping an answer can fail; an older kept answer is then not taken for the latest). `asked`: the latest
 * answer asked which of these wines was meant. Null when there is nothing to go on; the ids are still to be checked
 * against the household's cellar by the caller.
 */
export function shownInConversation(
  conversation: SavedSommelierConversation | null,
  messages: readonly ChatMessage[],
): { cards: string[]; asked: boolean } | null {
  if (!conversation) return null;
  const earlier = messages.slice(0, -1);
  const previous = earlier.findLast((m) => m.role === "user");
  const answersSent = earlier.filter((m) => m.role === "assistant").length;
  if (!previous || answersSent === 0) return null;
  const kept = conversation.messages;
  const lastQuestion = kept.findLast((m) => m.role === "user");
  if (!lastQuestion || lastQuestion.text.trim() !== previous.text.trim()) return null;
  const answers = kept
    .flatMap((m) => (m.role === "assistant" ? [m.answer] : []))
    .slice(-answersSent)
    .reverse();
  for (const [n, answer] of answers.entries()) {
    // The latest answer asked which wine was meant (with candidates or, nothing discussed, none): the reply is read
    // as naming it ("Tignanello", "de 2016").
    if (n === 0 && answer.stock && answer.stock.wine === null)
      return { cards: [...answer.stock.candidates], asked: true };
    const cards = cardsOf(answer);
    if (cards.length > 0)
      return {
        cards,
        asked: false,
      };
  }
  return null;
}
