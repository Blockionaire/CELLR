import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type {
  SommelierAnswer,
  SommelierConversationList,
  SommelierConversationPage,
  SommelierConversationSummary,
} from "@cellr/domain";
import {
  ACTIVE_KEY,
  allConversations,
  emptied,
  grouped,
  isUuid,
  keptIn,
  LIST_KEY,
  newDraft,
  opened,
  slotOf,
  threadKey,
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
    c.setQueryData<ListData>(LIST_KEY, data(page([summary("old", daysAgo(2))])));
    return c;
  };

  it("a new conversation gets its id: its turns move, the open conversation follows, the list shows it on top", () => {
    const c = client();
    const draft = newDraft();
    c.setQueryData<Active>(ACTIVE_KEY, draft);
    c.setQueryData(threadKey(slotOf(draft)), asked);
    const at = keptIn(c, slotOf(draft), {
      conversationId: ID,
      conversation: summary(ID, daysAgo(0)),
    });
    expect(at).toBe(ID);
    expect(c.getQueryData<ThreadState>(threadKey(ID))).toMatchObject({
      turns: asked.turns,
      nextBefore: null,
    });
    expect(c.getQueryData(threadKey(draft.key))).toBeUndefined();
    // The same conversation on screen (its key stays, so the question box keeps what is being typed).
    expect(c.getQueryData<Active>(ACTIVE_KEY)).toEqual({ key: draft.key, id: ID });
    expect(allConversations(c.getQueryData<ListData>(LIST_KEY)).map((x) => x.id)).toEqual([
      ID,
      "old",
    ]);
  });

  it("another conversation was opened meanwhile: it stays open, and the answer still has its own place", () => {
    const c = client();
    const draft = newDraft();
    c.setQueryData(threadKey(slotOf(draft)), asked);
    // The person opened an old conversation while the question was on its way.
    c.setQueryData<Active>(ACTIVE_KEY, opened("old"));
    c.setQueryData<ThreadState>(threadKey("old"), { turns: [], lastAskedAt: 1 });
    const at = keptIn(c, slotOf(draft), { conversationId: ID });
    expect(at).toBe(ID);
    expect(c.getQueryData<Active>(ACTIVE_KEY)).toEqual({ key: "old", id: "old" });
    expect(c.getQueryData<ThreadState>(threadKey("old"))!.turns).toEqual([]);
    expect(c.getQueryData<ThreadState>(threadKey(ID))!.turns).toEqual(asked.turns);
  });

  it("a follow-up stays where it is", () => {
    const c = client();
    c.setQueryData<Active>(ACTIVE_KEY, opened(ID));
    c.setQueryData(threadKey(ID), asked);
    expect(keptIn(c, ID, { conversationId: ID })).toBe(ID);
    expect(c.getQueryData<ThreadState>(threadKey(ID))).toEqual(asked);
  });

  it("a replay that was kept in a conversation already on screen does not replace it", () => {
    const c = client();
    const draft = newDraft();
    c.setQueryData<Active>(ACTIVE_KEY, draft);
    c.setQueryData(threadKey(slotOf(draft)), asked);
    const held: ThreadState = {
      turns: [{ role: "user", text: "Earlier", id: "q0" }],
      lastAskedAt: 5,
    };
    c.setQueryData(threadKey(ID), held);
    keptIn(c, slotOf(draft), { conversationId: ID });
    expect(c.getQueryData<ThreadState>(threadKey(ID))).toEqual(held);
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
    c.setQueryData<ListData>(LIST_KEY, data(page([summary("a", daysAgo(1))], { total: 40 })));
    c.setQueryData<ThreadState>(threadKey("z"), { turns: [], lastAskedAt: 1 });
    keptIn(c, "z", { conversationId: "z", conversation: summary("z", daysAgo(0)) });
    const list = c.getQueryData<ListData>(LIST_KEY)!;
    expect(allConversations(list).map((x) => x.id)).toEqual(["z", "a"]);
    expect(list.pages[0]!.total).toBe(40);
  });

  it("finds the conversation a question is on its way in, a draft included", () => {
    const c = new QueryClient();
    expect(waitingSlot(c)).toBeNull();
    c.setQueryData<ThreadState>(threadKey("a"), { turns: [], lastAskedAt: 1 });
    const draft = newDraft();
    c.setQueryData<ThreadState>(threadKey(slotOf(draft)), {
      turns: [{ role: "user", text: "Still asking", id: "q" }],
      lastAskedAt: null,
    });
    expect(waitingSlot(c)).toBe(draft.key);
  });

  it("a conversation keeps the title it was read with", () => {
    const state = threadStateFrom({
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
