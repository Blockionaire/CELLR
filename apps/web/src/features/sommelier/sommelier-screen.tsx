"use client";

import Link from "next/link";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { ThumbsDown, ThumbsUp, type LucideIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  annotationEmphasis,
  BUDGET_EUROS,
  BUDGETS,
  ERROR_MESSAGES,
  type Budget,
  type BuySuggestion,
  type PairingVerdict,
  type SommelierAnswer,
  type SommelierBottle,
  type SommelierConversationList,
  type SommelierConversationPage,
  type SommelierConversationView,
  type SommelierRating,
} from "@cellr/domain";
import { ApiError, errorMessage } from "@/lib/api";
import { Button, buttonStyles } from "@/ui/button";
import { Chip } from "@/ui/chip";
import { EmptyState } from "@/ui/empty-state";
import { plainSentence } from "./plain-sentence";
import { stockConclusion } from "./stock-lines";
import { PlanView } from "./plan-view";
import { buyPriceLabel, checkNote, checkSentence } from "./check-sentence";
import { BottleCard } from "./bottle-card";
import {
  InteractiveCard,
  InteractiveCounted,
  interactivePart,
  StockWords,
  type InteractiveTurn,
} from "./interactive/interactive-answer";
import { servingNote } from "./annotation-lines";
import { QuantityView } from "./quantity-view";
import { MenuView } from "./menu-view";
import { cn } from "@/ui/cn";
import { ChevronRightIcon, ScanIcon } from "@/ui/icons";
import { Logo } from "@/ui/logo";
import { PageHeader } from "@/ui/page-header";
import { Sheet } from "@/ui/sheet";
import { ChatSkeleton } from "@/ui/skeletons";
import { useToast } from "@/ui/toast";
import { ofHousehold, shownHousehold, useOlderMessages, useThread } from "./history/hooks";
import { SommelierHistory, type ChatThread } from "./history/history-shell";
import {
  historyKeys,
  keptIn,
  newDraft,
  opened,
  readActive,
  setActive,
  slotOf,
  withoutSummary,
  type Active,
  type ListData,
  type ThreadState,
} from "./history/store";
import { StartScreen, type StartSuggestion } from "./premium/start-screen";
import {
  CHAT_KEY,
  updateChat,
  useAskSommelier,
  useChat,
  useChatAsking,
  useNewConversation,
  useRateAnswer,
} from "./hooks";
import {
  chatExpired,
  EMPTY_CHAT,
  newQuestionId,
  askableAnswer,
  shownCards,
  spoken,
  type ChatState,
  type Turn,
} from "./turns";

const CHIPS = ["tonight", "steak", "peak", "guests", "fish", "keep"] as const;
/** Questions that lean on the person's own taste (shown while it is in use). */
const PERSONAL_CHIPS = ["love", "new", "match"] as const;
/** With no bottles yet, the questions that still have an answer: about the cellar itself. */
const EMPTY_CHIPS = ["bottles", "space"] as const;
/** On a phone, this many example questions show; the rest wait behind "More ideas". */
const SHOWN_ON_PHONE = 2;
/** A wait this long gets a second, calmer line under "Thinking…". */
const STILL_WORKING_AFTER_MS = 8000;

/** The general sommelier: anything about the cellar. Its conversation is kept (see sommelier-conversation.ts). */
export function SommelierScreen({
  hasBottles,
  conversation,
  interactive = false,
  history,
}: {
  hasBottles: boolean;
  /** The kept conversation, read with the page; left out when it could not be, and the screen reads it itself. */
  conversation?: SommelierConversationView | undefined;
  /** The switch `sommelier_interactive`: answers that carry the app's counted facts are drawn with them. */
  interactive?: boolean | undefined;
  /**
   * The switch `sommelier_conversations`: the chat keeps a history of conversations. What the page could read of
   * it comes along; left out (the switch off), the screen is the one of before, with its one kept conversation.
   */
  history?:
    | {
        /** Whose history, in which household (as the page was drawn): everything of it is held under the two. */
        person: string;
        household: string | null;
        list: SommelierConversationList | undefined;
        conversation: SommelierConversationPage | undefined;
        requested: string | undefined;
        /** For the start screen: the person's name and a wine at the end of its window, as Home knows them. */
        name: string | null;
        suggestion: StartSuggestion | null;
      }
    | undefined;
}) {
  const t = useTranslations("sommelier");
  const chat = (thread?: ChatThread) => (
    <SommelierChat
      // A conversation of the history is its own chat: opening another starts with an empty question box.
      key={thread?.active.key}
      mode="chat"
      title={t("title")}
      subtitle={t("subtitle")}
      chips={CHIPS.map((id) => t(`chips.${id}`))}
      hasBottles={hasBottles}
      conversation={conversation}
      interactive={interactive}
      thread={thread}
      start={history ? { name: history.name, suggestion: history.suggestion } : undefined}
    />
  );
  if (!history) return chat();
  return (
    <SommelierHistory
      person={history.person}
      household={history.household}
      list={history.list}
      conversation={history.conversation}
      requested={history.requested}
    >
      {chat}
    </SommelierHistory>
  );
}

/** No conversation of the history: what the history's hooks are given when the chat is not part of one. */
const NO_THREAD: Active = { key: "none", id: null };
const NO_KEYS = historyKeys("none", null);

const BUDGET_KEY = "cellr.budget";

const budgetListeners = new Set<() => void>();
const readBudget = (): Budget => {
  try {
    const saved = window.localStorage.getItem(BUDGET_KEY);
    if (saved && (BUDGETS as readonly string[]).includes(saved)) return saved as Budget;
  } catch {
    // storage blocked: the default will do
  }
  return "mid";
};

/** The budget for buying, remembered on this phone; "mid" (€15–30) until chosen. */
function useBudget(): [Budget, (b: Budget) => void] {
  const budget = useSyncExternalStore(
    (l) => {
      budgetListeners.add(l);
      return () => budgetListeners.delete(l);
    },
    readBudget,
    () => "mid" as Budget,
  );
  return [
    budget,
    (b) => {
      try {
        window.localStorage.setItem(BUDGET_KEY, b);
      } catch {
        // only a convenience
      }
      for (const l of budgetListeners) l();
    },
  ];
}

/**
 * A conversation with the sommelier. "tonight" is the same sommelier asked about tonight's dish or evening: it
 * judges the bottles in the cellar honestly, and suggests wines to buy, within the budget, when none fit.
 *
 * The general chat ("chat") is kept: in the query cache while the app is open (so it is there again after a wine
 * page, with a question still on its way), and on the server for 7 days (so it is there again after the app was
 * closed). Coming back only shows it: nothing is asked again. Tonight's conversation stays on this screen.
 */
export function SommelierChat({
  mode,
  title,
  subtitle,
  chips,
  hasBottles,
  initialQuestion,
  conversation,
  interactive = false,
  thread,
  start,
}: {
  mode: "chat" | "tonight";
  title: string;
  subtitle: string;
  /** Tappable starting questions. */
  chips: readonly string[];
  hasBottles: boolean;
  /** A question asked from elsewhere (Home's "steak tonight"): asked at once, as if typed here. */
  initialQuestion?: string | undefined;
  /** The general chat's kept conversation, as the page read it. */
  conversation?: SommelierConversationView | undefined;
  /**
   * The switch `sommelier_interactive` (the general chat only; Tonight never draws it): an answer that carries a
   * sound `interactive` part is drawn with the interactive components, every other answer exactly as before.
   */
  interactive?: boolean | undefined;
  /**
   * The general chat as one conversation of the history (switch `sommelier_conversations`): its turns are held
   * under that conversation, a question names it, and an answer goes to the conversation of its question whatever
   * is open by then. Left out: the one kept conversation of before, unchanged.
   */
  thread?: ChatThread | undefined;
  /** What the start screen of a conversation of the history greets and suggests with. */
  start?: { name: string | null; suggestion: StartSuggestion | null } | undefined;
}) {
  const t = useTranslations("sommelier");
  const te = useTranslations();
  // Sommelier Premium (the same switch as the history): the redrawn screen. Without it, everything as before.
  const premium = thread !== undefined;
  const toast = useToast();
  const client = useQueryClient();
  const ask = useAskSommelier(mode);
  const [budget, setBudget] = useBudget();
  const kept = mode === "chat";
  const single = useChat(kept && !thread, conversation);
  const keys = thread?.keys ?? NO_KEYS;
  const threaded = useThread(
    keys,
    thread?.active ?? NO_THREAD,
    thread?.initial,
    thread?.knownActivity,
    thread !== undefined,
  );
  const chat = thread ? threaded : single;
  /** Where this chat's turns are held: its conversation of the history, or the one kept conversation. */
  const chatKey: QueryKey = thread ? keys.thread(slotOf(thread.active)) : CHAT_KEY;
  const older = useOlderMessages(keys, thread?.active ?? NO_THREAD);
  const [localTurns, setLocalTurns] = useState<Turn[]>(() =>
    initialQuestion ? [{ role: "user", text: initialQuestion }] : [],
  );
  // A conversation of the history the server no longer has (deleted on another device, or past its time; found out
  // when it was read again): its old copy is not shown, nor asked in.
  const gone =
    thread !== undefined && chat.error instanceof ApiError && chat.error.code === "NOT_FOUND";
  const turns = kept ? (gone ? [] : (chat.data?.turns ?? [])) : localTurns;
  /**
   * Always from the latest turns: an answer that arrives after the screen was left still lands in the kept chat.
   * `at`: where the turns are held, as it was when the question was sent (another conversation may be open now).
   */
  const setTurns = (update: (current: Turn[]) => Turn[], at: QueryKey = chatKey) =>
    kept
      ? updateChat(client, (state) => ({ ...state, turns: update(state.turns) }), at)
      : setLocalTurns(update);
  /** The kept chat as it stands now; a copy older than its 7 days is let go first (an app left open that long). */
  const liveTurns = () => {
    // The history's conversations are not let go here: the server decides how long each one lives.
    if (!kept || thread) return turns;
    if (!chatExpired(client.getQueryData<ChatState>(CHAT_KEY), Date.now())) return turns;
    updateChat(client, () => EMPTY_CHAT);
    return [];
  };
  // A kept question may still be on its way from before the screen was left: it counts as asking, so it is never
  // asked twice and the conversation cannot be cleared under it.
  const askingKept = useChatAsking();
  const pending = kept ? askingKept : ask.isPending;
  // Only when the page could not bring the conversation along: it is being read, and nothing is asked meanwhile.
  const restoring = kept && chat.isPending;
  // A conversation of the history that could not be read (gone, or no connection): nothing is asked in it.
  const unreadable = thread !== undefined && chat.isError && (chat.data === undefined || gone);
  // A conversation of the history that is being read again (another device asked in it): a question sent now
  // would be overwritten by that reading, so it waits the moment it takes.
  const rereading = thread !== undefined && chat.isFetching && !chat.isPending;
  // In the history, the wait is shown in the conversation that asked; in another one the question box says why
  // it waits.
  const waitingHere = thread ? pending && turns.at(-1)?.role === "user" : pending;
  const busyElsewhere = pending && !waitingHere;
  const reset = useNewConversation();
  // Set at once (the pending state shows a render later): a double tap cannot send the same question twice.
  const sending = useRef(false);
  const [draft, setDraft] = useState("");
  // The person's own taste is used unless they ask for general advice (for this conversation only).
  const [personal, setPersonal] = useState(true);
  const [moreIdeas, setMoreIdeas] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const newest = useRef<HTMLLIElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // Older messages were put in front: the reader stays where they were, not at the end.
  const prepended = useRef(false);
  // Premium: the end of the conversation is out of view (the reader scrolled up): a way back to it is offered.
  const [away, setAway] = useState(false);
  useEffect(() => {
    const el = end.current;
    if (!premium || !el || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver(([entry]) => setAway(!entry!.isIntersecting), {
      // Well out of view, not just under the question box.
      rootMargin: "0px 0px 240px 0px",
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [premium]);

  // Opened again after the kept conversation's 7 days (the app stayed open): its old copy goes, unseen and unsent.
  useEffect(() => {
    if (kept && !pending) liveTurns();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on arrival only
  }, []);

  // Keep the newest words in view, only when the conversation moves on (a reader who scrolled up stays put): a
  // question and the wait at the end; a new answer as well, unless it is taller than the screen, which is then
  // shown from its top (on a phone, a menu with its cards would otherwise open at its last line).
  const waiting = pending || turns.at(-1)?.role === "user";
  // The one answer that offers "Waarom deze wijn?" (turns.ts): it survives an error, a stock answer and a reload.
  const askable = askableAnswer(turns);
  useEffect(() => {
    if (prepended.current) {
      prepended.current = false;
      return;
    }
    // The start screen is read from its greeting down: there is no newest word to bring into view yet.
    if (premium && turns.length === 0) return;
    end.current?.scrollIntoView({ block: "end" });
    const answer = waiting ? null : newest.current;
    if (answer && answer.getBoundingClientRect().top < 0) answer.scrollIntoView({ block: "start" });
  }, [turns.length, waiting, premium]);

  // The question box grows with its question, up to its maximum height (about four lines); beyond that it scrolls.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  // What an answer without words of its own says: the plain answer's sentence, or, for an AI answer whose words the
  // check replaced (V1+ `check`), the sentence made from its cards. It is also what goes along as the chat so far.
  const basicSentence = (a: SommelierAnswer) => unworded(a, t);

  async function send(text: string) {
    const question = text.trim();
    if (question === "" || pending || restoring || unreadable || rereading || sending.current)
      return;
    // In the kept chat the question gets its id here, so sending it again can never keep it twice.
    const asked = { role: "user", text: question, id: kept ? newQuestionId() : undefined } as const;
    const history: Turn[] = [...liveTurns().filter((x) => x.role !== "error"), asked];
    setTurns((current) => [...current, asked]);
    setDraft("");
    await answer(history, asked);
  }

  /** Asks about the conversation so far (ending in the person's question) and adds the answer. */
  async function answer(history: Turn[], asked: { text: string; id?: string | undefined }) {
    const messages = history
      .map((x) => spoken(x, basicSentence))
      .filter((m): m is NonNullable<typeof m> => m !== null)
      .slice(-10);
    sending.current = true;
    // The conversation of this question, as it is now: the answer goes there, whatever is open when it arrives.
    const askedAt = chatKey;
    const askedIn = thread ? slotOf(thread.active) : null;
    const conversationId = thread?.active.id ?? null;
    try {
      // What the conversation has established so far, as the last answer's plan returned it (Sommelier 3.0).
      // Only when the sommelier's latest answer was a plan: a state from before an ordinary answer or an error
      // is stale, and is not sent.
      const latest = history.findLast((x) => x.role === "sommelier");
      const lastPlan = latest?.role === "sommelier" ? latest.answer.plan : null;
      // The wines on the latest answer's cards, for a follow-up that points back at "this wine": a hint only (the
      // server prefers its kept conversation and checks every id against the cellar).
      const shown = shownCards(history);
      const { saved, ...reply } = await ask.mutateAsync({
        messages,
        ...(lastPlan ? { state: lastPlan.state } : {}),
        ...(shown.length > 0 ? { shown } : {}),
        mode,
        budget: mode === "tonight" ? budget : null,
        personal,
        ...(asked.id ? { questionId: asked.id } : {}),
        ...(conversationId ? { conversationId } : {}),
        // The history: the household this screen shows. The server refuses another before anything is asked or
        // kept (a draft of before a switch of household elsewhere never begins a conversation in the other one).
        ...(thread ? { householdId: shownHousehold(client, keys) ?? undefined } : {}),
      });
      // An answer kept in another household than the one on screen is not shown here.
      if (thread && saved?.householdId !== undefined)
        ofHousehold({ householdId: saved.householdId }, shownHousehold(client, keys));
      // The history: a first answer gives the conversation its id; its turns move there, and so does this answer.
      // A reading of the list that is still on its way does not know this answer: it is not waited for.
      if (askedIn !== null && saved) await client.cancelQueries({ queryKey: keys.list });
      const at =
        askedIn !== null && saved ? keys.thread(keptIn(client, keys, askedIn, saved)) : askedAt;
      setTurns(
        (current) => [
          ...current,
          {
            role: "sommelier",
            answer: reply,
            ...(saved ? { id: saved.messageId, rating: null } : {}),
          },
        ],
        at,
      );
      // Kept: its 7 days start again from this question. (The history: by the server's clock, which is what the
      // list compares with to see a question asked elsewhere.)
      if (kept && saved)
        updateChat(
          client,
          (state) => ({
            ...state,
            lastAskedAt: saved.conversation
              ? Date.parse(saved.conversation.lastActivityAt)
              : Date.now(),
          }),
          at,
        );
    } catch (e) {
      // The screen no longer shows the right history (the household changed elsewhere, or the person is no longer
      // a member): the history deals with it (the page is drawn again; for someone removed, it is cleared first).
      // The question stays with its reason, to be asked again there.
      const lostScope = thread?.lose(e) ?? false;
      const stillOpen = () => {
        const now = readActive(client, keys);
        return now !== undefined && slotOf(now) === askedIn;
      };
      // The history: the conversation is no longer there (its time ran out, or it was deleted on another device).
      // Nothing more can be asked in it: it leaves the list, and the question is offered again in a new one.
      if (
        !lostScope &&
        askedIn !== null &&
        conversationId &&
        e instanceof ApiError &&
        e.code === "NOT_FOUND"
      ) {
        await client.cancelQueries({ queryKey: keys.list });
        client.setQueryData<ListData>(keys.list, (data) => withoutSummary(data, conversationId));
        const wasOpen = stillOpen();
        client.removeQueries({ queryKey: keys.thread(conversationId), exact: true });
        const fresh = newDraft();
        client.setQueryData<ThreadState>(keys.thread(fresh.key), {
          ...EMPTY_CHAT,
          turns: [
            { role: "error", message: t("history.gone"), retry: asked.text, questionId: undefined },
          ],
        });
        if (wasOpen) setActive(client, keys, fresh);
        else
          toast.show(t("history.goneElsewhere"), {
            tone: "error",
            action: {
              label: t("history.showQuestion"),
              onClick: () => setActive(client, keys, fresh),
            },
          });
        return;
      }
      // The history: the person has gone to another conversation meanwhile. The failure is in the one that asked;
      // it is said here too, with the way back to it (a conversation without an answer is not in the list).
      if (!lostScope && askedIn !== null && !stillOpen())
        toast.show(t("history.failedElsewhere"), {
          tone: "error",
          action: {
            label: t("history.showQuestion"),
            onClick: () =>
              setActive(
                client,
                keys,
                conversationId ? opened(conversationId) : { key: askedIn, id: null },
              ),
          },
        });
      setTurns(
        (current) => [
          ...current,
          {
            role: "error",
            message: errorMessage(e, (k) => te(k), ERROR_MESSAGES),
            retry: asked.text,
            // A question id the history already holds for another conversation (409, not retryable) would be
            // refused again: the retry asks afresh. Still being answered (409, retryable): the same id, so it gets
            // that answer once it is there.
            questionId:
              e instanceof ApiError && e.code === "CONFLICT" && !e.retryable ? undefined : asked.id,
          },
        ],
        askedAt,
      );
    } finally {
      sending.current = false;
    }
  }

  /**
   * Tries a failed question again. In the kept chat it is the same question (the same id: had it reached the
   * server after all, its kept answer comes back, without a second call), moved to the end; Tonight asks anew.
   */
  function retry(failed: Extract<Turn, { role: "error" }>) {
    const id = failed.questionId;
    if (!kept || !id) return void send(failed.retry);
    if (pending || restoring || unreadable || rereading || sending.current) return;
    const asked = { role: "user", text: failed.retry, id } as const;
    const others = (list: Turn[]) =>
      list.filter((x) => x !== failed && !(x.role === "user" && x.id === id));
    const before = others(liveTurns()).filter((x) => x.role !== "error");
    setTurns((current) => [...others(current), asked]);
    void answer([...before, asked], asked);
  }

  /** A new conversation: in the kept chat the old one is deleted first, so it is never sent to the model again. */
  function startOver() {
    if (!kept) return setLocalTurns([]);
    // The history: the old conversation stays; a new one opens beside it.
    if (thread) return thread.onNew();
    reset.mutate(undefined, {
      onError: () => toast.show(t("newChatFailed"), { tone: "error" }),
    });
  }

  // Asked from Home: the question is already on screen (see the initial state); fetch its answer once, and
  // take it out of the address so a reload does not ask again.
  const askedFirst = useRef(false);
  useEffect(() => {
    if (!initialQuestion || askedFirst.current) return;
    askedFirst.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    void answer([{ role: "user", text: initialQuestion }], { text: initialQuestion });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(draft);
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter makes a new line.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(draft);
    }
  }

  // An empty cellar: no wine advice yet, but questions about the cellar itself (how many bottles, how much room)
  // still have true answers, so the chat stays, with an invitation to add the first bottle and factual examples.
  const empty = !hasBottles && mode === "chat";
  const examples = empty
    ? EMPTY_CHIPS.map((id) => t(`emptyChips.${id}`))
    : [
        ...(mode === "chat" && personal
          ? PERSONAL_CHIPS.map((id) => t(`personalChips.${id}`))
          : []),
        ...chips,
      ];
  // The general sommelier with more questions than fit on a phone: the rest go behind "More ideas" there.
  // (Tonight keeps its own row of dishes, which starts with the most common ones.)
  const compact = mode === "chat" && examples.length > SHOWN_ON_PHONE;

  return (
    <div
      className={cn(
        "mx-auto w-full max-w-2xl pb-24 lg:pb-0",
        // Premium, desktop: the pane is as tall as the window, so the question box rests at its foot from the
        // first answer on and never moves when a card opens (handover item 4).
        premium && "lg:flex lg:min-h-dvh lg:flex-col",
      )}
    >
      {premium ? (
        <header className="flex items-center justify-between gap-3 pb-4 pt-5 lg:pt-8">
          <div className="flex min-w-0 items-center gap-3">
            {/* The mark only decorates: the name beside it is the heading. */}
            <span aria-hidden="true" className="flex shrink-0">
              <Logo variant="mark" className="h-9" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-headline leading-tight tracking-[-0.01em] text-ink">
                {t("premium.brand")}
              </h1>
              {/* Nothing is claimed about a conversation that is still being read or could not be. */}
              {!restoring && !unreadable && (
                <p
                  className="truncate text-small text-ink-2"
                  data-testid={thread?.title && turns.length > 0 ? "conversation-title" : undefined}
                >
                  {thread?.title && turns.length > 0 ? thread.title : t("premium.newHere")}
                </p>
              )}
            </div>
          </div>
          {thread?.actions}
        </header>
      ) : (
        <PageHeader title={title} subtitle={subtitle} />
      )}

      <div className={cn("flex flex-col gap-6", premium && "lg:flex-1")}>
        {restoring && thread && <ChatSkeleton label={t("history.opening")} />}
        {unreadable && (
          <div
            role="alert"
            data-testid="conversation-unreadable"
            className="rounded-card bg-raised p-5"
          >
            <p className="text-body text-ink">
              {chat.error instanceof ApiError && chat.error.code === "NOT_FOUND"
                ? t("history.gone")
                : t("history.openFailed")}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {!(chat.error instanceof ApiError && chat.error.code === "NOT_FOUND") && (
                <Button size="sm" onClick={() => void chat.refetch()} loading={chat.isFetching}>
                  {t("retry")}
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={thread?.onNew}>
                {t("newChat")}
              </Button>
            </div>
          </div>
        )}
        {turns.length > 0 && !thread && (
          <Button
            variant="ghost"
            size="sm"
            className="-mt-3 self-end"
            onClick={startOver}
            disabled={pending}
            loading={reset.isPending}
          >
            {t("newChat")}
          </Button>
        )}
        {premium && turns.length === 0 && !restoring && !unreadable && (
          <StartScreen
            name={start?.name ?? null}
            hasBottles={hasBottles}
            personal={personal}
            suggestion={start?.suggestion ?? null}
            recent={thread?.recent ?? []}
            busy={pending || rereading}
            onAsk={(text) => void send(text)}
            onDraft={(text) => {
              setDraft(text);
              box.current?.focus();
            }}
            onOpen={(id) => thread?.onOpen(id)}
            purchaseCheck={<PurchaseCheckEntry />}
          />
        )}
        {!premium && mode === "chat" && turns.length === 0 && !restoring && !unreadable && (
          <PurchaseCheckEntry />
        )}
        {!premium && empty && turns.length === 0 && !restoring && !unreadable && (
          <EmptyState
            title={t("emptyTitle")}
            body={t("emptyBody")}
            action={
              <Link href="/cellar/add" className={buttonStyles({ variant: "primary", size: "lg" })}>
                {t("emptyAction")}
              </Link>
            }
          />
        )}
        {!premium && turns.length === 0 && !restoring && !unreadable && (
          <section aria-labelledby="chips-title" data-testid="example-questions">
            <h2
              id="chips-title"
              className="mb-3 text-caption font-medium uppercase tracking-[0.14em] text-bronze"
            >
              {t("tryThese")}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {examples.map((label, i) => (
                <Chip
                  key={label}
                  // On a phone only the first few show: the rest are one tap away, so the screen stays the chat's.
                  className={compact && i >= SHOWN_ON_PHONE ? "max-sm:hidden" : undefined}
                  onClick={() => void send(label)}
                >
                  {label}
                </Chip>
              ))}
              {compact && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setMoreIdeas(true)}
                  data-testid="more-ideas"
                  className="h-9 px-2 text-small font-medium text-accent-fg underline-offset-4 hover:underline sm:hidden"
                >
                  {t("moreIdeas", { count: examples.length - SHOWN_ON_PHONE })}
                </button>
              )}
            </div>
            {compact && (
              <Sheet
                open={moreIdeas}
                onClose={() => setMoreIdeas(false)}
                title={t("moreIdeasTitle")}
              >
                <div className="flex flex-wrap gap-2 pb-2" data-testid="more-ideas-list">
                  {examples.slice(SHOWN_ON_PHONE).map((label) => (
                    <Chip
                      key={label}
                      onClick={() => {
                        setMoreIdeas(false);
                        void send(label);
                      }}
                    >
                      {label}
                    </Chip>
                  ))}
                </div>
              </Sheet>
            )}
          </section>
        )}

        {!empty && !(premium && (restoring || unreadable)) && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <Chip
              selected={personal}
              onClick={() => setPersonal(!personal)}
              data-testid="use-taste"
            >
              {t("taste.use")}
            </Chip>
            {/* A way to the profile, so a button of its own; quieter than the taste toggle beside it. Its touch
                area reaches beyond the pill to 44px high. */}
            <Link
              href="/taste-profile"
              data-testid="taste-profile"
              className={buttonStyles({
                variant: "secondary",
                size: "sm",
                className:
                  "gap-1 pr-3 after:absolute after:inset-x-0 after:-inset-y-1 after:rounded-full",
              })}
            >
              {t("taste.profile")}
              <ChevronRightIcon size={16} className="text-ink-3" />
            </Link>
          </div>
        )}

        {mode === "tonight" && (
          <section aria-labelledby="budget-title" data-testid="budget">
            <h2
              id="budget-title"
              className="mb-1 text-caption font-medium uppercase tracking-[0.14em] text-bronze"
            >
              {t("budgetTitle")}
            </h2>
            <p className="mb-3 text-small text-ink-3">{t("budgetHint")}</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="budget-title">
              {BUDGETS.map((b) => (
                <Chip
                  key={b}
                  role="radio"
                  aria-pressed={undefined}
                  aria-checked={budget === b}
                  selected={budget === b}
                  onClick={() => setBudget(b)}
                >
                  {budgetLabel(b)}
                </Chip>
              ))}
            </div>
          </section>
        )}

        {/* The log is the wrapper: a list that is itself a log would lose its list items. */}
        {thread && (chat.data as ThreadState | undefined)?.nextBefore != null && (
          <Button
            variant="ghost"
            size="sm"
            className="self-center"
            data-testid="older-messages"
            loading={older.isPending}
            onClick={() => {
              prepended.current = true;
              const had = turns.length;
              older.mutate(undefined, {
                // Nothing came in front after all: the next answer scrolls into view as ever.
                onSuccess: () => {
                  if ((client.getQueryData<ThreadState>(chatKey)?.turns.length ?? had) === had)
                    prepended.current = false;
                },
                onError: () => {
                  prepended.current = false;
                  toast.show(t("history.olderFailed"), { tone: "error" });
                },
              });
            }}
          >
            {t("history.older")}
          </Button>
        )}
        <div
          role="log"
          aria-label={premium ? t("premium.conversation") : t("conversation")}
          aria-live="polite"
        >
          <ol className={cn("flex flex-col", premium ? "gap-6" : "gap-5")}>
            {turns.map((turn, i) => (
              <li
                // The history: by the turn's own id, so messages put in front do not redraw the ones on screen
                // (an open card stays open). A failure has no id and keeps its place.
                key={thread && turn.role !== "error" && turn.id ? turn.id : i}
                ref={i === turns.length - 1 ? newest : undefined}
                className="scroll-mt-4"
              >
                {turn.role === "user" && <UserBubble text={turn.text} />}
                {turn.role === "sommelier" && (
                  <Answer
                    answer={turn.answer}
                    // What the question before it asked about the wines (how to serve, how long to keep): the
                    // cards show that first.
                    emphasis={emphasisOf(turns[i - 1])}
                    premium={premium ? { at: turn.restored ? (turn.at ?? null) : null } : null}
                    // A quick answer belongs to the last question asked back, not to an older one.
                    onReply={turn === turns.at(-1) ? (text) => void send(text) : undefined}
                    // Interactive UX: only in the general chat, and only where the switch is on.
                    interactive={
                      interactive && mode === "chat"
                        ? {
                            newest: turn === turns.at(-1),
                            askable: turn === askable,
                            // Brought back from the kept conversation, or no longer the latest: its numbers
                            // are those of when it was counted, and it says so.
                            older: turn !== turns.at(-1) || turn.restored === true,
                            // Not while a question is on its way (it would not be sent).
                            onAsk:
                              pending || restoring ? undefined : (text: string) => void send(text),
                          }
                        : null
                    }
                    feedback={
                      kept && turn.id ? (
                        <AnswerFeedback
                          messageId={turn.id}
                          rating={turn.rating ?? null}
                          chatKey={chatKey}
                        />
                      ) : null
                    }
                  />
                )}
                {turn.role === "error" && (
                  <div
                    role="alert"
                    className="max-w-[92%] rounded-[22px] rounded-bl-[8px] bg-raised p-4 ring-1 ring-hairline"
                  >
                    <p className="text-body text-ink">
                      {t("failed")} {turn.message}
                    </p>
                    <Button className="mt-3" size="sm" onClick={() => retry(turn)}>
                      {t("retry")}
                    </Button>
                  </div>
                )}
              </li>
            ))}
            {waitingHere && <Waiting premium={premium} />}
          </ol>
        </div>
        <div ref={end} className="scroll-mb-44" />

        {/* A pill that floats above the bottom bar; on wide screens it simply follows the conversation. */}
        <form
          onSubmit={submit}
          className={cn(
            "pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom))] z-20 bg-linear-to-t from-canvas via-canvas/90 to-transparent px-5 pb-3 pt-8",
            premium
              ? // Docked at the foot of the pane: where it rests and where it sticks are the same place, so nothing
                // that opens above it can move it.
                "lg:sticky lg:bottom-0 lg:mt-auto lg:px-0 lg:pb-4 lg:pt-8"
              : "lg:sticky lg:bottom-4 lg:bg-none lg:p-0",
          )}
        >
          {premium && away && turns.length > 0 && (
            <div className="pointer-events-none mx-auto mb-2 flex max-w-2xl justify-center">
              <button
                type="button"
                aria-label={t("premium.latest")}
                title={t("premium.latest")}
                data-testid="jump-latest"
                onClick={() =>
                  end.current?.scrollIntoView({
                    block: "end",
                    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                      ? "auto"
                      : "smooth",
                  })
                }
                className="reveal pointer-events-auto grid size-11 place-items-center lg:size-10 rounded-full bg-surface text-ink-2 shadow-raised ring-1 ring-hairline transition-colors duration-quick hover:text-ink"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M12 5v14M5.5 12.5 12 19l6.5-6.5" />
                </svg>
              </button>
            </div>
          )}
          {busyElsewhere && (
            <p
              role="status"
              data-testid="busy-elsewhere"
              className="pointer-events-auto mx-auto mb-2 max-w-2xl px-5 text-caption text-ink-2"
            >
              {t("history.busyElsewhere")}
            </p>
          )}
          <div
            className={cn(
              "pointer-events-auto mx-auto flex max-w-2xl items-end gap-2 rounded-[28px] bg-surface p-1.5 pl-5 shadow-raised ring-1 ring-hairline focus-within:ring-accent-fg",
              premium &&
                "transition-shadow duration-quick ease-cellr focus-within:ring-2 focus-within:ring-accent-fg/60",
            )}
          >
            <textarea
              ref={box}
              // The history's "new conversation" puts the cursor here.
              id={thread ? "sommelier-question" : undefined}
              aria-label={t("question")}
              placeholder={mode === "tonight" ? t("placeholderTonight") : t("placeholder")}
              rows={1}
              maxLength={800}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              className="max-h-29 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-body text-ink placeholder:text-ink-3 focus-visible:outline-none"
            />
            <Button
              type="submit"
              aria-label={t("send")}
              className="size-11 shrink-0 px-0"
              loading={waitingHere}
              disabled={
                draft.trim() === "" || restoring || unreadable || rereading || busyElsewhere
              }
            >
              <SendIcon />
            </Button>
          </div>
          {premium && (
            <p className="pointer-events-none mx-auto mt-2 hidden max-w-2xl px-5 text-caption text-ink-3 lg:block">
              {t("premium.hint")}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}

/** The sentence of an answer that has no words of its own (see `basicSentence`). */
const unworded = (
  a: SommelierAnswer,
  t: Parameters<typeof plainSentence>[1],
  stock: Parameters<typeof plainSentence>[2] = {},
) => (a.source === "ai" ? checkSentence(a, t) : plainSentence(a, t, stock));
/** What the question before an answer asked about its wines, for the cards' facts (see annotationEmphasis). */
const emphasisOf = (turn: Turn | undefined) =>
  turn?.role === "user" ? annotationEmphasis(turn.text) : null;

const budgetLabel = (b: Budget) => {
  const [low, high] = BUDGET_EUROS[b];
  return high === null ? `€${low}+` : low === 0 ? `< €${high}` : `€${low}–${high}`;
};

/** The way into the Koopcheck: photograph a bottle in a shop and see whether it is worth buying. */
function PurchaseCheckEntry() {
  const t = useTranslations("purchaseCheck");
  return (
    <Link
      href="/sommelier/purchase-check"
      data-testid="purchase-check-entry"
      className="group flex items-center gap-4 rounded-card bg-surface p-4 shadow-raised ring-1 ring-hairline transition-transform duration-150 ease-cellr active:scale-[0.99]"
    >
      <span
        aria-hidden="true"
        className="grid size-12 shrink-0 place-items-center rounded-full bg-accent/10 text-accent-fg"
      >
        <ScanIcon size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-title leading-snug text-ink">
          {t("entryTitle")}
        </span>
        <span className="mt-0.5 block text-small text-ink-2">{t("entryBody")}</span>
      </span>
      <ChevronRightIcon size={18} className="shrink-0 text-ink-3" />
    </Link>
  );
}

/**
 * The sommelier at work. A long wait gets a second, calmer line, said once (the status is a polite live region); it
 * goes with the answer or the error, when this goes.
 */
function Waiting({ premium = false }: { premium?: boolean }) {
  const t = useTranslations("sommelier");
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLong(true), STILL_WORKING_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <li role="status">
      <span className="inline-flex items-center gap-2.5 rounded-full bg-surface py-2 pl-4 pr-5 text-small text-ink-2 ring-1 ring-hairline">
        <span aria-hidden="true" className="flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-accent-fg motion-safe:animate-pulse" />
          <span className="size-1.5 rounded-full bg-accent-fg motion-safe:animate-pulse [animation-delay:200ms]" />
          <span className="size-1.5 rounded-full bg-accent-fg motion-safe:animate-pulse [animation-delay:400ms]" />
        </span>
        <span className="motion-safe:animate-pulse">
          {premium ? t("premium.thinking") : t("thinking")}
        </span>
      </span>
      {long && (
        <p data-testid="still-working" className="mt-2 pl-4 text-small text-ink-3">
          {t("stillWorking")}
        </p>
      )}
    </li>
  );
}

function SendIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
    </svg>
  );
}

function UserBubble({ text }: { text: string }) {
  const t = useTranslations("sommelier");
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap rounded-[22px] rounded-br-[8px] bg-accent px-4 py-3 text-body text-accent-ink">
        <span className="sr-only">{t("you")}: </span>
        {text}
      </p>
    </div>
  );
}

const noChange = () => () => {};

/**
 * Whose answer this is (Sommelier Premium): the mark and the name, and for an answer read from the history when it
 * was given. The moment is written by the reader's own clock, so it is added once the page is alive in the browser
 * (the server's clock and language of dates are not theirs).
 */
function Byline({ at, className }: { at: string | null; className?: string }) {
  const t = useTranslations("sommelier");
  const format = useFormatter();
  const alive = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );
  return (
    <p className={cn("flex min-w-0 items-center gap-2 px-0", className)}>
      {/* The name is said with the answer's own words (below); the moment of an earlier answer is said here. */}
      <span aria-hidden="true" className="flex shrink-0 items-center gap-2">
        <Logo variant="mark" className="h-4 shrink-0" />
        <span className="text-caption font-medium uppercase tracking-[0.14em] text-bronze">
          {t("premium.brand")}
        </span>
      </span>
      {at && alive && (
        <span className="truncate text-caption text-ink-3" data-testid="answered-at">
          {t("premium.answeredAt", {
            when: format.dateTime(new Date(at), {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            }),
          })}
        </span>
      )}
    </p>
  );
}

/**
 * An answer arrives in its parts, one after the other: the sommelier's words, then the bottles it points at,
 * then what to buy. Each part is shown as soon as it is there (nothing is held back to look like typing).
 */
export function Answer({
  answer,
  emphasis = null,
  feedback,
  onReply,
  interactive = null,
  premium = null,
}: {
  answer: SommelierAnswer;
  emphasis?: "serving" | "keeping" | null;
  feedback?: ReactNode;
  onReply?: ((text: string) => void) | undefined;
  /** Where this answer stands in an interactive chat; null: the switch is off (or this is Tonight). */
  interactive?: InteractiveTurn | null;
  /**
   * Sommelier Premium: the answer is drawn as editorial type under the sommelier's name, not as a bubble. `at`: when
   * it was given, for an answer read from the history (its cards are a picture of that moment). Null: as before.
   */
  premium?: { at: string | null } | null;
}) {
  const t = useTranslations("sommelier");
  let i = 0;
  // Interactive UX: the app's counted facts, when the switch is on and the answer carries a sound part. Otherwise
  // null, and everything below is drawn exactly as before.
  const part = interactive ? interactivePart(answer) : null;
  // Arriving, an answer's parts rise in one after the other. Brought back from the kept conversation (or no longer
  // the latest) an interactive answer is simply there: its entrance is not played again (backlog S2-33). Any other
  // answer (the switch off, no part) as before.
  const reveal = part && interactive?.older ? undefined : "reveal";
  const note = checkNote(answer.check, t);
  // The app's serving facts lead: when a sentence of the model's differed from them and was left out, say so.
  const served = servingNote(answer.servingCheck, t);
  // Sommelier V1+ (`annotate`, `quantities`): the app's own facts for the cards, when the answer carries them.
  const annotationOf = (vintageId: string) =>
    answer.annotations?.find((a) => a.vintageId === vintageId) ?? null;
  const card = (bottle: SommelierBottle, first: boolean) => {
    const legacy = (
      <BottleCard
        bottle={bottle}
        first={first}
        annotation={annotationOf(bottle.vintageId)}
        emphasis={emphasis}
      />
    );
    return part && interactive ? (
      <InteractiveCard
        part={part}
        answer={answer}
        bottle={bottle}
        first={first}
        emphasis={emphasis}
        turn={interactive}
        legacy={legacy}
      />
    ) : (
      legacy
    );
  };
  const quantity = answer.quantity ? (
    <QuantityView
      quantity={answer.quantity}
      nameOf={(vintageId) => {
        const bottle = answer.bottles.find((b) => b.vintageId === vintageId);
        return bottle ? `${bottle.producer} ${bottle.wineName}` : null;
      }}
    />
  ) : null;
  // Sommelier 3.0: the engines' plan is drawn as it is; nothing below it is a model's wording.
  if (answer.plan)
    return (
      <div className="flex flex-col gap-3">
        {premium && <Byline at={premium.at} />}
        {answer.personal && (
          <p className="px-1 text-caption font-medium text-accent-fg" data-testid="personal">
            {t("taste.used")}
          </p>
        )}
        <PlanView
          plan={answer.plan}
          bottles={[...answer.bottles, ...(answer.otherBottles ?? [])]}
          card={card}
          onReply={onReply}
        />
        {quantity}
        {/* The engines answered because V1 had no model (the `fallback` part): say so, as a plain answer does. */}
        <div
          className={cn(
            "flex items-center gap-3 px-1",
            answer.reason ? "justify-between" : "justify-end",
          )}
        >
          {answer.reason && (
            <p className="text-caption text-ink-3" data-testid="answer-reason">
              {t(`reason.${answer.reason}`)}
            </p>
          )}
          {feedback}
        </div>
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <div
        className={cn(
          reveal,
          premium
            ? "px-1"
            : "max-w-[92%] rounded-[22px] rounded-bl-[8px] bg-surface px-5 py-4 shadow-raised ring-1 ring-hairline",
        )}
        style={{ "--i": i++ } as React.CSSProperties}
      >
        {premium ? (
          <Byline at={premium.at} className="mb-2" />
        ) : (
          <p
            aria-hidden="true"
            className="mb-1.5 text-caption font-medium uppercase tracking-[0.14em] text-bronze"
          >
            {t("sommelier")}
          </p>
        )}
        {answer.personal && (
          <p className="mb-1.5 text-caption font-medium text-accent-fg" data-testid="personal">
            {t("taste.used")}
          </p>
        )}
        {answer.verdict && <VerdictBadge verdict={answer.verdict} />}
        <p
          className={cn(
            "whitespace-pre-wrap",
            // A stock answer drawn with its planner: compact facts (StockWords). Any other answer as before.
            !(part && answer.stock) &&
              (premium
                ? "font-display text-[1.375rem] leading-[1.875rem] tracking-[-0.005em] text-pretty"
                : "font-display text-title"),
            "text-ink",
          )}
        >
          <span className="sr-only">{premium ? t("premium.brand") : t("sommelier")}: </span>
          {answer.check?.text === "replaced" || answer.text === null ? (
            // Drawn with the planner beside it: one wording for one verdict (what is sent on as the chat so far
            // stays the plain sentence, `basicSentence`).
            part && answer.stock ? (
              <StockWords
                text={unworded(answer, t, { possibly: true })}
                conclusion={stockConclusion(answer.stock, { possibly: true })}
              />
            ) : (
              unworded(answer, t, { possibly: part !== null })
            )
          ) : (
            answer.text
          )}
        </p>
        {note && (
          <p className="mt-2 text-caption text-ink-3" data-testid="check-note">
            {note}
          </p>
        )}
        {served && (
          <p className="mt-2 text-caption text-ink-3" data-testid="serving-note">
            {served}
          </p>
        )}
      </div>
      {/* V1+ `menu`: the wines are shown with their course, in the order of the meal, instead of as a plain list. */}
      {answer.menu && (
        <div className={reveal} style={{ "--i": i++ + 1 } as React.CSSProperties}>
          <MenuView
            menu={answer.menu}
            card={(vintageId, first) => {
              const bottle = answer.bottles.find((b) => b.vintageId === vintageId);
              return bottle ? card(bottle, first) : null;
            }}
          />
        </div>
      )}
      {!answer.menu && answer.bottles.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {answer.bottles.map((b, n) => (
            <li
              key={b.vintageId}
              className={reveal}
              style={{ "--i": i++ + 1 } as React.CSSProperties}
            >
              {card(b, n === 0)}
            </li>
          ))}
        </ul>
      )}
      {quantity && (
        <div className={reveal} style={{ "--i": i++ + 1 } as React.CSSProperties}>
          {quantity}
        </div>
      )}
      {answer.buy && answer.buy.length > 0 && (
        <div className={reveal} style={{ "--i": i++ + 2 } as React.CSSProperties}>
          <BuyList items={answer.buy} checked={answer.check !== undefined} />
        </div>
      )}
      {part && interactive?.older && <InteractiveCounted part={part} />}
      <div className="flex items-center justify-between gap-3 px-1">
        <p className="text-caption text-ink-3">
          {answer.source === "ai" ? t("aiNote") : answer.reason ? t(`reason.${answer.reason}`) : ""}
        </p>
        {feedback}
      </div>
    </div>
  );
}

/**
 * Was this answer useful? Two quiet thumbs under a kept answer: one tap chooses, a tap on the chosen one takes it
 * back, a tap on the other changes it. No questions asked. The choice shows at once and is kept with the answer.
 */
function AnswerFeedback({
  messageId,
  rating,
  chatKey,
}: {
  messageId: string;
  rating: SommelierRating | null;
  /** Where the answer is held (a conversation of the history, or the one kept conversation). */
  chatKey: QueryKey;
}) {
  const t = useTranslations("sommelier");
  const toast = useToast();
  const rate = useRateAnswer(
    messageId,
    () => toast.show(t("feedback.failed"), { tone: "error" }),
    chatKey,
  );
  const choose = (value: SommelierRating) =>
    rate.mutate({ messageId, rating: rating === value ? null : value });
  return (
    <div
      role="group"
      aria-label={t("feedback.label")}
      data-testid="answer-feedback"
      className="-my-2 -mr-2 flex shrink-0 items-center"
    >
      <RateButton
        icon={ThumbsUp}
        label={t("feedback.positive")}
        pressed={rating === "positive"}
        onClick={() => choose("positive")}
      />
      <RateButton
        icon={ThumbsDown}
        label={t("feedback.negative")}
        pressed={rating === "negative"}
        onClick={() => choose("negative")}
      />
    </div>
  );
}

function RateButton({
  icon: Icon,
  label,
  pressed,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "grid size-10 place-items-center rounded-full transition-[color,background-color,transform] duration-150 ease-cellr hover:bg-raised active:scale-90",
        pressed ? "text-accent-fg" : "text-ink-3 hover:text-ink-2",
      )}
    >
      <Icon
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        fill={pressed ? "currentColor" : "none"}
        fillOpacity={pressed ? 0.2 : undefined}
      />
    </button>
  );
}

const VERDICT_TONE: Record<PairingVerdict, string> = {
  match: "bg-ready-bg text-ready-ink",
  partial: "bg-peak-bg text-peak-ink",
  none: "bg-raised text-ink-2 ring-1 ring-hairline",
};
const VERDICT_DOT: Record<PairingVerdict, string> = {
  match: "bg-ready",
  partial: "bg-peak",
  none: "bg-ink-3",
};

/** How well the cellar answers it, in one honest word or three. */
function VerdictBadge({ verdict }: { verdict: PairingVerdict }) {
  const t = useTranslations("sommelier");
  return (
    <p
      data-testid="verdict"
      className={cn(
        "mb-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-caption font-semibold",
        VERDICT_TONE[verdict],
      )}
    >
      <span aria-hidden="true" className={cn("size-2 rounded-full", VERDICT_DOT[verdict])} />
      {t(`verdict.${verdict}`)}
    </p>
  );
}

/** Wines worth buying for it: clearly not from the cellar. */
function BuyList({ items, checked }: { items: readonly BuySuggestion[]; checked: boolean }) {
  const t = useTranslations("sommelier");
  return (
    <section
      aria-label={t("buyTitle")}
      data-testid="buy"
      className="rounded-card border border-dashed border-hairline bg-canvas p-4"
    >
      <h3 className="text-caption font-medium uppercase tracking-[0.14em] text-bronze">
        {t("buyTitle")}
      </h3>
      <p className="mt-1 text-small text-ink-3">{t(checked ? "check.buyHint" : "buyHint")}</p>
      {/* A checked answer never shows the model's price: the person's own budget once, or that none is known. */}
      {checked && items[0] && (
        <p
          className="mt-2 inline-block rounded-full bg-raised px-3 py-1 text-caption font-semibold text-ink tnum"
          data-testid="buy-price"
        >
          {buyPriceLabel(items[0], t)}
        </p>
      )}
      <ul className="mt-3 flex flex-col divide-y divide-hairline">
        {items.map((b) => (
          <li
            key={b.wine}
            className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-0"
          >
            <span className="min-w-0">
              <span className="block font-display text-title text-ink">{b.wine}</span>
              <span className="mt-0.5 block text-small text-ink-2">{b.why}</span>
            </span>
            {!checked && b.price && (
              <span className="shrink-0 rounded-full bg-raised px-3 py-1 text-caption font-semibold text-ink tnum">
                {b.price}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
