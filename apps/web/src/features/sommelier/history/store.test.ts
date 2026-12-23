import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type {
  SommelierAnswer,
  SommelierConversationList,
  SommelierConversationPage,
  SommelierConversationSummary,
} from "@cellr/domain";
import {
  allConversations,
  emptied,
  grouped,
  historyKeys,
  isUuid,
  keptIn,
  newDraft,
  opened,
  otherScopes,
  slotOf,
  staleThreads,
  threadStateFrom,
  today,
  waitingSlot,
  withOlder,
  withoutSummary,
  withSummary,
  type Active,
  type ListData,
  type ThreadState,
} from "./store";

const K = historyKeys("p1", "h1");
const NOON = new Date(2026, 11, 14, 12, 0, 0).getTime();
const daysAgo = (n: number, hour = 9) => new Date(2026, 11, 14 - n, hour, 0, 0).toISOString();
const summary = (
  id: string,
  lastActivityAt: string,
  extra: Partial<SommelierConversationSummary> = {},
): SommelierConversationSummary => ({
  id,
  title: `Conversation ${id}`,
  titleSource: "auto",
  pinned: false,
  createdAt: lastActivityAt,
  lastActivityAt,
  ...extra,
});
const page = (
  conversations: SommelierConversationSummary[],
  extra: Partial<SommelierConversationList> = {},
): SommelierConversationList => ({
  householdId: "h1",
  conversations,
  next: null,
  total: conversations.length,
  retentionDays: 7,
  ...extra,
});
const data = (...pages: SommelierConversationList[]): ListData => ({
  pages,
  pageParams: pages.map((_, i) => (i === 0 ? null : `cursor-${i}`)),
});
const ANSWER = {
  source: "ai",
  text: "Open the Barolo.",
  basic: null,
  bottles: [],
} as never as SommelierAnswer;

describe("the list as the screen holds it", () => {
  it("shows every conversation once, pinned first, then the one asked in last", () => {
    const list = allConversations(
      data(
        page([summary("a", daysAgo(0)), summary("b", daysAgo(1))], { next: "c1" }),
        // The second page repeats one (a question was asked meanwhile) and brings a pinned old one.
        page([summary("b", daysAgo(1)), summary("c", daysAgo(40), { pinned: true })]),
      ),
    );
    expect(list.map((c) => c.id)).toEqual(["c", "a", "b"]);
  });

  it("puts a conversation that was asked in on top, counts a new one, and keeps the cursor of the last page", () => {
    const before = data(
      page([summary("a", daysAgo(1)), summary("b", daysAgo(2))], { next: "c1", total: 5 }),
      page([summary("c", daysAgo(3))], { next: "c2", total: null }),
    );
    const moved = withSummary(before, summary("c", daysAgo(0)))!;
    expect(moved.pages).toHaveLength(1);
    expect(moved.pages[0]!.conversations.map((c) => c.id)).toEqual(["c", "a", "b"]);
    expect(moved.pages[0]).toMatchObject({ total: 5, next: "c2", retentionDays: 7 });

    const added = withSummary(before, summary("new", daysAgo(0)))!;
    expect(added.pages[0]!.conversations.map((c) => c.id)).toEqual(["new", "a", "b", "c"]);
    expect(added.pages[0]!.total).toBe(6);
  });

  it("takes a deleted conversation out and counts it; an unknown id changes nothing", () => {
    const before = data(page([summary("a", daysAgo(0)), summary("b", daysAgo(1))]));
    expect(withoutSummary(before, "a")!.pages[0]).toMatchObject({
      conversations: [{ id: "b" }],
      total: 1,
    });
    expect(withoutSummary(before, "zzz")!.pages[0]!.total).toBe(2);
    expect(emptied(before)!.pages[0]).toMatchObject({ conversations: [], total: 0, next: null });
  });

  it("leaves a list that was never read alone", () => {
    expect(withSummary(undefined, summary("a", daysAgo(0)))).toBeUndefined();
    expect(withoutSummary(undefined, "a")).toBeUndefined();
    expect(emptied(undefined)).toBeUndefined();
  });
});

describe("the groups of the history", () => {
  it("groups by the calendar day of the last question, pinned apart, empty groups left out", () => {
    const groups = grouped(
      [
        summary("pin", daysAgo(90), { pinned: true }),
        summary("today", daysAgo(0, 0)),
        // Yesterday evening is yesterday, also when it is fewer than 24 hours ago.
        summary("yesterday", daysAgo(1, 23)),
        summary("week", daysAgo(7)),
        summary("month", daysAgo(8)),
        summary("older", daysAgo(31)),
      ],
      NOON,
    );
    expect(groups.map((g) => [g.group, g.conversations.map((c) => c.id)])).toEqual([
      ["pinned", ["pin"]],
      ["today", ["today"]],
      ["yesterday", ["yesterday"]],
      ["week", ["week"]],
      ["month", ["month"]],
      ["older", ["older"]],
    ]);
    expect(grouped([summary("a", daysAgo(3))], NOON).map((g) => g.group)).toEqual(["week"]);
  });

  it("a clock that is behind the server's still says today", () => {
    expect(grouped([summary("a", new Date(NOON + 120_000).toISOString())], NOON)[0]!.group).toBe(
      "today",
    );
  });
});

describe("a conversation's turns", () => {
  const conversationPage = (
    ids: string[],
    nextBefore: number | null,
  ): SommelierConversationPage => ({
    householdId: "h1",
    conversation: summary("c", daysAgo(0)),
    nextBefore,
    messages: ids.flatMap((id) => [
      { id: `q${id}`, role: "user" as const, text: `Question ${id}`, createdAt: daysAgo(1) },
      {
        id: `a${id}`,
        role: "assistant" as const,
        answer: ANSWER,
        rating: null,
        createdAt: daysAgo(1),
      },
    ]),
  });

  it("are answers of an earlier moment, each with its time", () => {
    const state = threadStateFrom(conversationPage(["2", "3"], 5));
    expect(state.nextBefore).toBe(5);
    expect(state.turns.map((t) => t.role)).toEqual(["user", "sommelier", "user", "sommelier"]);
    expect(state.turns[1]).toMatchObject({ restored: true, at: daysAgo(1), id: "a2" });
  });

  it("older messages go in front, none twice", () => {
    const state = threadStateFrom(conversationPage(["2", "3"], 5));
    const more = withOlder(state, conversationPage(["1", "2"], null));
    expect(more.turns.map((t) => (t.role === "error" ? "" : t.id))).toEqual([
      "q1",
      "a1",
      "q2",
      "a2",
      "q3",
      "a3",
    ]);
    expect(more.nextBefore).toBeNull();
  });
});

describe("an answer goes to the conversation of its question", () => {
  const ID = "0b0f6f4e-52f1-4c5e-9a55-0c8b8a1f3c11";
  const asked: ThreadState = {
    turns: [{ role: "user", text: "What tonight?", id: "q1" }],
    lastAskedAt: null,
  };
  const client = () => {
    const c = new QueryClient();
    c.setQueryData<ListData>(K.list, data(page([summary("old", daysAgo(2))])));
    return c;
  };

  it("a new conversation gets its id: its turns move, the open conversation follows, the list shows it on top", () => {
    const c = client();
    const draft = newDraft();
    c.setQueryData<Active>(K.active, draft);
    c.setQueryData(K.thread(slotOf(draft)), asked);
    const at = keptIn(c, K, slotOf(draft), {
      conversationId: ID,
      conversation: summary(ID, daysAgo(0)),
    });
    expect(at).toBe(ID);
    expect(c.getQueryData<ThreadState>(K.thread(ID))).toMatchObject({
      turns: asked.turns,
      nextBefore: null,
    });
    expect(c.getQueryData(K.thread(draft.key))).toBeUndefined();
    // The same conversation on screen (its key stays, so the question box keeps what is being typed).
    expect(c.getQueryData<Active>(K.active)).toEqual({ key: draft.key, id: ID });
    expect(allConversations(c.getQueryData<ListData>(K.list)).map((x) => x.id)).toEqual([
      ID,
      "old",
    ]);
  });

  it("another conversation was opened meanwhile: it stays open, and the answer still has its own place", () => {
    const c = client();
    const draft = newDraft();
    c.setQueryData(K.thread(slotOf(draft)), asked);
    // The person opened an old conversation while the question was on its way.
    c.setQueryData<Active>(K.active, opened("old"));
    c.setQueryData<ThreadState>(K.thread("old"), { turns: [], lastAskedAt: 1 });
    const at = keptIn(c, K, slotOf(draft), { conversationId: ID });
    expect(at).toBe(ID);
    expect(c.getQueryData<Active>(K.active)).toEqual({ key: "old", id: "old" });
    expect(c.getQueryData<ThreadState>(K.thread("old"))!.turns).toEqual([]);
    expect(c.getQueryData<ThreadState>(K.thread(ID))!.turns).toEqual(asked.turns);
  });

  it("a follow-up stays where it is", () => {
    const c = client();
    c.setQueryData<Active>(K.active, opened(ID));
    c.setQueryData(K.thread(ID), asked);
    expect(keptIn(c, K, ID, { conversationId: ID })).toBe(ID);
    expect(c.getQueryData<ThreadState>(K.thread(ID))).toEqual(asked);
  });

  it("a replay that was kept in a conversation already on screen does not replace it", () => {
    const c = client();
    const draft = newDraft();
    c.setQueryData<Active>(K.active, draft);
    c.setQueryData(K.thread(slotOf(draft)), asked);
    const held: ThreadState = {
      turns: [{ role: "user", text: "Earlier", id: "q0" }],
      lastAskedAt: 5,
    };
    c.setQueryData(K.thread(ID), held);
    keptIn(c, K, slotOf(draft), { conversationId: ID });
    expect(c.getQueryData<ThreadState>(K.thread(ID))).toEqual(held);
  });
});

describe("ids", () => {
  it("only a uuid names a conversation", () => {
    expect(isUuid("0b0f6f4e-52f1-4c5e-9a55-0c8b8a1f3c11")).toBe(true);
    for (const bad of ["", "new:abc", "../etc", "0b0f6f4e52f14c5e9a550c8b8a1f3c11", null, 4])
      expect(isUuid(bad)).toBe(false);
    expect(slotOf(opened("x"))).toBe("x");
    expect(slotOf(newDraft())).toMatch(/^new:/);
  });
});

describe("review fixes", () => {
  it("a conversation the loaded pages did not hold is shown without being counted as one more", () => {
    const list = data(page([summary("a", daysAgo(0))], { total: 40, next: "cursor" }));
    const far = summary("z", daysAgo(20), { title: "Renamed" });
    const shown = withSummary(list, far, false)!;
    expect(allConversations(shown).map((c) => c.id)).toEqual(["a", "z"]);
    expect(shown.pages[0]!.total).toBe(40);
    // A conversation that was just made is one more.
    expect(withSummary(list, far)!.pages[0]!.total).toBe(41);
  });

  it("a follow-up in a conversation far down the list moves it up and counts nothing", () => {
    const c = new QueryClient();
    c.setQueryData<ListData>(K.list, data(page([summary("a", daysAgo(1))], { total: 40 })));
    c.setQueryData<ThreadState>(K.thread("z"), { turns: [], lastAskedAt: 1 });
    keptIn(c, K, "z", { conversationId: "z", conversation: summary("z", daysAgo(0)) });
    const list = c.getQueryData<ListData>(K.list)!;
    expect(allConversations(list).map((x) => x.id)).toEqual(["z", "a"]);
    expect(list.pages[0]!.total).toBe(40);
  });

  it("finds the conversation a question is on its way in, a draft included", () => {
    const c = new QueryClient();
    expect(waitingSlot(c, K)).toBeNull();
    c.setQueryData<ThreadState>(K.thread("a"), { turns: [], lastAskedAt: 1 });
    const draft = newDraft();
    c.setQueryData<ThreadState>(K.thread(slotOf(draft)), {
      turns: [{ role: "user", text: "Still asking", id: "q" }],
      lastAskedAt: null,
    });
    expect(waitingSlot(c, K)).toBe(draft.key);
  });

  it("a conversation keeps the title it was read with", () => {
    const state = threadStateFrom({
      householdId: "h1",
      conversation: summary("a", daysAgo(0), { title: "Fish supper" }),
      messages: [],
      nextBefore: null,
    } as SommelierConversationPage);
    expect(state.title).toBe("Fish supper");
  });

  it("the day used for the headings is the same number all day", () => {
    expect(today()).toBe(today());
    expect(new Date(today()).getHours()).toBe(0);
  });
});

describe("the history is held per person and household", () => {
  const A = "0b0f6f4e-52f1-4c5e-9a55-0c8b8a1f3c11";
  const B = "1c1f6f4e-52f1-4c5e-9a55-0c8b8a1f3c22";
  const C = "2d2f6f4e-52f1-4c5e-9a55-0c8b8a1f3c33";
  const held = (text: string): ThreadState => ({
    turns: [
      { role: "user", text, id: "q" },
      { role: "sommelier", answer: {} as SommelierAnswer },
    ],
    lastAskedAt: 1,
  });

  it("another person, or another household, has its own entries: nothing of one is read as the other's", () => {
    const c = new QueryClient();
    const mine = historyKeys("p1", "h1");
    const otherHousehold = historyKeys("p1", "h2");
    const otherPerson = historyKeys("p2", "h1");
    c.setQueryData<ListData>(mine.list, data(page([summary("a", daysAgo(0))])));
    c.setQueryData(mine.thread(A), held("mine"));
    c.setQueryData<Active>(mine.active, opened(A));
    for (const keys of [otherHousehold, otherPerson]) {
      expect(c.getQueryData(keys.list)).toBeUndefined();
      expect(c.getQueryData(keys.thread(A))).toBeUndefined();
      expect(c.getQueryData(keys.active)).toBeUndefined();
      expect(waitingSlot(c, keys)).toBeNull();
    }
    expect(new Set([mine.scope, otherHousehold.scope, otherPerson.scope]).size).toBe(3);
  });

  it("drawn for another household, the screen lets the old one's entries go, and keeps its own and the rest", () => {
    const c = new QueryClient();
    const before = historyKeys("p1", "h1");
    const now = historyKeys("p1", "h2");
    c.setQueryData<ListData>(before.list, data(page([summary("a", daysAgo(0))])));
    c.setQueryData(before.thread(A), held("old household"));
    c.setQueryData<Active>(before.active, opened(A));
    c.setQueryData(now.thread(B), held("this household"));
    c.setQueryData(["sommelier", "conversation"], { kept: true });
    c.removeQueries(otherScopes(now));
    expect(c.getQueryData(before.list)).toBeUndefined();
    expect(c.getQueryData(before.thread(A))).toBeUndefined();
    expect(c.getQueryData(before.active)).toBeUndefined();
    expect(c.getQueryData(now.thread(B))).toEqual(held("this household"));
    // The one kept conversation of before the history is not the history's.
    expect(c.getQueryData(["sommelier", "conversation"])).toEqual({ kept: true });
  });

  it("a copy the list no longer has goes; the open one is read again; a waiting question and a draft stay", () => {
    const c = new QueryClient();
    const draft = newDraft();
    c.setQueryData(K.thread(A), held("still listed"));
    c.setQueryData(K.thread(B), held("deleted on another device"));
    c.setQueryData(K.thread(C), held("open, deleted elsewhere"));
    const waiting = "3e3f6f4e-52f1-4c5e-9a55-0c8b8a1f3c44";
    c.setQueryData<ThreadState>(K.thread(waiting), {
      turns: [{ role: "user", text: "On its way", id: "q" }],
      lastAskedAt: 1,
    });
    c.setQueryData<ThreadState>(K.thread(slotOf(draft)), { turns: [], lastAskedAt: null });
    const { dropped, stale } = staleThreads(c, K, new Set([A]), C);
    expect(dropped).toEqual([B]);
    expect(stale).toBe(true);
    expect(c.getQueryData(K.thread(A))).toBeDefined();
    expect(c.getQueryData(K.thread(B))).toBeUndefined();
    // The open one is not dropped from under the screen: it is read again, and says it is gone if it is.
    expect(c.getQueryData(K.thread(C))).toBeDefined();
    expect(c.getQueryData(K.thread(waiting))).toBeDefined();
    expect(c.getQueryData(K.thread(slotOf(draft)))).toBeDefined();
  });

  it("nothing is stale while the list still has every copy", () => {
    const c = new QueryClient();
    c.setQueryData(K.thread(A), held("listed"));
    expect(staleThreads(c, K, new Set([A]), A)).toEqual({ dropped: [], stale: false });
  });
});
