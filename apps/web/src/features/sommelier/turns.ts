import {
  CHAT_MESSAGE_MAX,
  SOMMELIER_CONVERSATION_DAYS,
  type SommelierAnswer,
  type SommelierConversationView,
  type SommelierRating,
} from "@cellr/domain";

/**
 * One step of a conversation on screen. In the general chat a question and its answer carry the ids they are kept
 * under (the question's is chosen here, before it is sent), and an answer carries the person's rating of it.
 */
export type Turn =
  | { role: "user"; text: string; id?: string | undefined }
  | {
      role: "sommelier";
      answer: SommelierAnswer;
      id?: string | undefined;
      rating?: SommelierRating | null;
      /** Brought back from the kept conversation (not answered in this visit): its numbers are of an earlier count. */
      restored?: true;
      /** When it was answered (ISO), for an answer read from the history: its cards are a picture of that moment. */
      at?: string;
    }
  | { role: "error"; message: string; retry: string; questionId?: string | undefined };

/** The general chat as the screen holds it, between visits (the query cache) and across them (the server). */
export interface ChatState {
  turns: Turn[];
  /** When the last kept question was asked (ms); null while nothing is kept. */
  lastAskedAt: number | null;
}

export const EMPTY_CHAT: ChatState = { turns: [], lastAskedAt: null };

/**
 * A kept conversation is gone 7 days after its last question. The server already hides it then; this is for a screen
 * (or an app) that stayed open that long: its copy is gone too, and is never sent to the model again.
 */
export const chatExpired = (state: ChatState | undefined, now: number) =>
  state?.lastAskedAt != null && now - state.lastAskedAt > SOMMELIER_CONVERSATION_DAYS * 86_400_000;

/** The kept conversation, as turns. */
export const chatStateFrom = (view: SommelierConversationView): ChatState => ({
  lastAskedAt: view.conversation ? Date.parse(view.conversation.lastActivityAt) : null,
  turns: (view.conversation?.messages ?? []).map((m): Turn =>
    m.role === "user"
      ? { role: "user", id: m.id, text: m.text }
      : { role: "sommelier", id: m.id, answer: m.answer, rating: m.rating, restored: true },
  ),
});

/** The words of a turn as the server wants them: only what was said, never what was shown. */
export const spoken = (turn: Turn, basic: (a: SommelierAnswer) => string) =>
  turn.role === "user"
    ? { role: "user" as const, text: turn.text }
    : turn.role === "sommelier"
      ? {
          role: "assistant" as const,
          // An answer may be longer than one turn of history may be (900 against 800 characters): sent whole, it
          // made every later question fail validation for as long as it stayed in the window.
          text: (turn.answer.text ?? basic(turn.answer)).slice(0, CHAT_MESSAGE_MAX),
        }
      : null;

/**
 * The answer "Waarom deze wijn?" is offered on (Sommelier Interactive UX): the latest of the model's own answers with
 * cards that is not a stock answer. What comes after it and is not such an answer (a question on its way or left
 * unanswered, an error, a stock answer, an answer without cards) does not take the action away; a newer such answer
 * does. So it is the same before and after a reload, where a failed question is no longer there.
 *
 * Only within what the server is sent: the screen sends the last `window` spoken turns, the new question included,
 * so the answer and the question it answered must fit in the `window - 2` turns before that question. An older
 * answer offers nothing: asked about, the model would see neither the dish nor its own advice.
 */
export const askableAnswer = (turns: readonly Turn[], window = 10): Turn | undefined =>
  turns
    .filter((t) => t.role !== "error")
    .slice(-(window - 2))
    .findLast(
      (t) =>
        t.role === "sommelier" &&
        t.answer.source === "ai" &&
        !t.answer.stock &&
        t.answer.bottles.length > 0,
    );

/** The person's rating of one answer, changed (null takes it back). */
export const withRating = (
  state: ChatState,
  messageId: string,
  rating: SommelierRating | null,
): ChatState => ({
  ...state,
  turns: state.turns.map((t) =>
    t.role === "sommelier" && t.id === messageId ? { ...t, rating } : t,
  ),
});

export const ratingIn = (state: ChatState | undefined, messageId: string) => {
  const turn = state?.turns.find((t) => t.role === "sommelier" && t.id === messageId);
  return turn?.role === "sommelier" ? (turn.rating ?? null) : null;
};

/** A new random id (RFC 4122 v4) for a question, also where `crypto.randomUUID` is missing (older Safari). */
export function newQuestionId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * The wines on the cards of the latest answer that showed any (its plan's other bottles are not cards), at most 12,
 * within the turns the server is sent: sent back with a follow-up as a hint of which wine "this one" is.
 */
export function shownCards(turns: readonly Turn[], window = 10): string[] {
  // Only the turns the server is sent (the screen sends the last `window` of them).
  const answer = turns
    .slice(-window)
    .findLast(
      (t): t is Extract<Turn, { role: "sommelier" }> =>
        t.role === "sommelier" && t.answer.bottles.length > 0,
    );
  return answer ? [...new Set(answer.answer.bottles.map((b) => b.vintageId))].slice(0, 12) : [];
}
