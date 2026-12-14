import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type {
  SavedSommelierMessage,
  SommelierConversationList,
  SommelierConversationPage,
  SommelierConversationSummary,
} from "@cellr/domain";
import type { ChatState, Turn } from "../turns";

/**
 * The sommelier's history as the screen holds it (switch `sommelier_conversations`). Everything is in the query
 * cache, like the one kept conversation before it: there again after any other screen, and cleared with the cache
 * when the person changes household or signs out.
 *
 * - the list of conversations (pages, as the server sorted them);
 * - one entry per conversation that was opened, under its id, or under a local name while it has none yet;
 * - which one is open.
 */
export const LIST_KEY = ["sommelier", "conversations"] as const;
export const ACTIVE_KEY = ["sommelier", "active"] as const;
/** Deliberately not a child of the old key `["sommelier", "conversation"]`: the two never share an entry. */
export const threadKey = (slot: string) => ["sommelier", "thread", slot] as const;
export type ThreadKey = ReturnType<typeof threadKey>;

/**
 * The open conversation. `key` names it on screen for as long as it is open (so a conversation that gets its id
 * with its first answer stays the same one, with the words being typed in it); `id` is the server's, null until
 * that first answer is kept.
 */
export interface Active {
  key: string;
  id: string | null;
}

const localId = () =>
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** A conversation that has not been asked anything yet: it exists on this screen only. */
export const newDraft = (): Active => ({ key: `new:${localId()}`, id: null });
export const opened = (id: string): Active => ({ key: id, id });
/** Where a conversation's turns are held: under its id once it has one. */
export const slotOf = (active: Active) => active.id ?? active.key;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

/** A conversation's turns as the screen holds them, with what is needed to page back and to notice a newer copy. */
export interface ThreadState extends ChatState {
  /** Send as `before` for older messages; null: these are the oldest. Undefined for a conversation not read yet. */
  nextBefore?: number | null;
  /** Its title as the server last gave it: shown when the list's loaded pages do not hold this conversation. */
  title?: string;
}

const turnOf = (m: SavedSommelierMessage): Turn =>
  m.role === "user"
    ? { role: "user", id: m.id, text: m.text }
    : {
        role: "sommelier",
        id: m.id,
        answer: m.answer,
        rating: m.rating,
        restored: true,
        ...(m.createdAt ? { at: m.createdAt } : {}),
      };

/** A page of a kept conversation, as turns: every answer is one of an earlier moment, and says so. */
export const threadStateFrom = (page: SommelierConversationPage): ThreadState => ({
  lastAskedAt: Date.parse(page.conversation.lastActivityAt),
  turns: page.messages.map(turnOf),
  nextBefore: page.nextBefore,
  title: page.conversation.title,
});

/** Older messages go in front; a message already on screen is not added twice. */
export function withOlder(state: ThreadState, page: SommelierConversationPage): ThreadState {
  const have = new Set(state.turns.map((t) => (t.role === "error" ? undefined : t.id)));
  return {
    ...state,
    turns: [...page.messages.filter((m) => !have.has(m.id)).map(turnOf), ...state.turns],
    nextBefore: page.nextBefore,
  };
}

// ---- The list --------------------------------------------------------------------------------------------------

export type ListData = InfiniteData<SommelierConversationList>;

/** The server's order: pinned first, then the one asked in last. */
export const byRecency = (a: SommelierConversationSummary, b: SommelierConversationSummary) =>
  Number(b.pinned) - Number(a.pinned) ||
  Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt) ||
  (a.id < b.id ? 1 : -1);

/** Every conversation the screen has, once, in order (pages can overlap after a change elsewhere). */
export function allConversations(data: ListData | undefined): SommelierConversationSummary[] {
  const seen = new Map<string, SommelierConversationSummary>();
  for (const page of data?.pages ?? [])
    for (const c of page.conversations) if (!seen.has(c.id)) seen.set(c.id, c);
  return [...seen.values()].sort(byRecency);
}

const mapList = (
  data: ListData | undefined,
  change: (
    list: SommelierConversationSummary[],
    total: number | null,
  ) => { list: SommelierConversationSummary[]; total: number | null },
): ListData | undefined => {
  if (!data || data.pages.length === 0) return data;
  const first = data.pages[0]!;
  const { list, total } = change(allConversations(data), first.total);
  // One page from here on: the order is the screen's own, and the cursor of the last page read still stands.
  return {
    pages: [{ ...first, conversations: list, total, next: data.pages.at(-1)!.next }],
    pageParams: [data.pageParams[0] ?? null],
  };
};

/**
 * A conversation that was asked in (new, or moved to the top), renamed or pinned. `created`: it did not exist
 * before, so there is one more; a conversation the loaded pages merely did not hold yet (found by search, or far
 * down the list) is shown without being counted twice.
 */
export const withSummary = (
  data: ListData | undefined,
  summary: SommelierConversationSummary,
  created = true,
) =>
  mapList(data, (list, total) => {
    const known = list.some((c) => c.id === summary.id);
    return {
      list: [...list.filter((c) => c.id !== summary.id), summary].sort(byRecency),
      total: total === null || known || !created ? total : total + 1,
    };
  });

export const withoutSummary = (data: ListData | undefined, id: string) =>
  mapList(data, (list, total) => {
    const known = list.some((c) => c.id === id);
    return {
      list: list.filter((c) => c.id !== id),
      total: total === null || !known ? total : Math.max(0, total - 1),
    };
  });

export const emptied = (data: ListData | undefined) =>
  data && data.pages.length > 0
    ? {
        pages: [{ ...data.pages[0]!, conversations: [], total: 0, next: null }],
        pageParams: [null],
      }
    : data;

// ---- Groups, as the panel shows them ---------------------------------------------------------------------------

export const GROUPS = ["pinned", "today", "yesterday", "week", "month", "older"] as const;
export type Group = (typeof GROUPS)[number];

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** The start of today on this device's clock: the same number all day, so it can be a store's snapshot. */
export const today = () => startOfDay(Date.now());

/** Which heading a conversation stands under: by the calendar day of its last question, on this device's clock. */
export function groupOf(c: SommelierConversationSummary, now: number): Group {
  if (c.pinned) return "pinned";
  // Whole calendar days between then and today (rounded: a day of 23 or 25 hours is still one day).
  const days = Math.round(
    (startOfDay(now) - startOfDay(Date.parse(c.lastActivityAt))) / 86_400_000,
  );
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days <= 7) return "week";
  if (days <= 30) return "month";
  return "older";
}

/** The list in its groups, each in the list's order; a group without conversations is left out. */
export function grouped(
  list: readonly SommelierConversationSummary[],
  now: number,
): Array<{ group: Group; conversations: SommelierConversationSummary[] }> {
  const by = new Map<Group, SommelierConversationSummary[]>();
  for (const c of list) {
    const g = groupOf(c, now);
    by.set(g, [...(by.get(g) ?? []), c]);
  }
  return GROUPS.flatMap((group) => {
    const conversations = by.get(group);
    return conversations ? [{ group, conversations }] : [];
  });
}

// ---- Changes to what the screen holds --------------------------------------------------------------------------

export const SEARCH_KEY = ["sommelier", "conversation-search"] as const;
export const THREADS_KEY = ["sommelier", "thread"] as const;

/** The conversation (or draft) a question is on its way in: the one whose last turn is still a question. */
export function waitingSlot(client: QueryClient): string | null {
  for (const [key, state] of client.getQueriesData<ThreadState>({ queryKey: THREADS_KEY }))
    if (state?.turns.at(-1)?.role === "user") return String(key[2]);
  return null;
}

export const readActive = (client: QueryClient) => client.getQueryData<Active>(ACTIVE_KEY);
export const setActive = (client: QueryClient, active: Active) =>
  client.setQueryData<Active>(ACTIVE_KEY, active);

/**
 * A question's answer was kept: the conversation has an id (now, or already). Its turns move under that id, the
 * open conversation follows if it is still the one that asked, and the list shows it on top. Returns where the
 * answer belongs: always the conversation of its question, whatever is open by now.
 */
export function keptIn(
  client: QueryClient,
  askedIn: string,
  saved: { conversationId: string; conversation?: SommelierConversationSummary | undefined },
): string {
  const id = saved.conversationId;
  if (askedIn !== id) {
    const draft = client.getQueryData<ThreadState>(threadKey(askedIn));
    // Not over a copy that is already there (the same question answered twice: a retry that was a replay).
    if (draft && !client.getQueryData<ThreadState>(threadKey(id)))
      client.setQueryData<ThreadState>(threadKey(id), { ...draft, nextBefore: null });
    // The open conversation follows first, so nothing on screen is left reading the entry that goes.
    const active = readActive(client);
    if (active && active.key === askedIn && active.id === null)
      setActive(client, { ...active, id });
    client.removeQueries({ queryKey: threadKey(askedIn), exact: true });
  }
  if (saved.conversation)
    client.setQueryData<ListData>(LIST_KEY, (data) =>
      // A first answer made the conversation; a later one only moved it up.
      withSummary(data, saved.conversation!, askedIn !== id),
    );
  return id;
}
