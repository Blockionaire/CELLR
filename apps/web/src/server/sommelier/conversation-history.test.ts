import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DomainError,
  type AskSommelier,
  type SavedSommelierMessage,
  type SommelierAnswer,
  type SommelierConversationSummary,
} from "@cellr/domain";
import {
  createSommelierChatService,
  decodeHistoryCursor,
  encodeHistoryCursor,
  type SommelierChatDeps,
} from "./conversation";
import {
  NOT_A_MEMBER,
  type HistoryBegin,
  type HistoryWatch,
  type HistoryExchangeEntry,
  type RecordedHistoryExchange,
  type SommelierConversationRepository,
  type SommelierHistoryRepository,
} from "./types";

const logged = vi.hoisted(() => [] as Array<{ event: string; fields: unknown }>);
vi.mock("@/server/log", () => ({
  logError: (event: string, _error: unknown, fields: unknown) =>
    void logged.push({ event, fields }),
}));
beforeEach(() => void logged.splice(0));

/**
 * THE CHAT SERVICE WITH A HISTORY (switch `sommelier_conversations`, migration 0084). What these tests hold:
 *  - a question lands in the conversation it names, a question that names none begins a new one;
 *  - before anything is asked: the keeping budget is spent, then the database takes the question's key; a
 *    conversation that is not the person's own, or a key used for another one, costs no model call;
 *  - a question sent again is answered from what was kept; one being answered by another request is waited for,
 *    never answered twice; a failed answer gives its reservation back;
 *  - the server's look-back reads the conversation named and no other (context isolation);
 *  - opening, listing, searching, renaming, pinning and deleting never ask the sommelier anything, and each spends
 *    its own budget first; a delete happens only in the household it was confirmed in;
 *  - with the switch off none of this exists, and the one conversation of 0046 works as before.
 */

const QID = "6f1c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const C1 = "11111111-1111-4111-8111-111111111111";
const C2 = "22222222-2222-4222-8222-222222222222";
const H_OTHER = "33333333-3333-4333-8333-333333333333";
/** The person's active household in these tests (an id, as the screen sends it). */
const H1 = "44444444-4444-4444-8444-444444444444";
/** What the screen sends with every change: the household it shows. */
const SHOWN = { householdId: H1 };
const VINTAGE_1 = "7000aaee-0000-4000-8000-000000000001";
const VINTAGE_2 = "7000aaee-0000-4000-8000-000000000002";

const answerOf = (text: string, vintageId?: string): SommelierAnswer => ({
  source: "ai",
  text,
  basic: null,
  bottles: vintageId
    ? [
        {
          vintageId,
          producer: "P",
          wineName: "W",
          year: 2019,
          type: "red",
          region: null,
          countryCode: null,
          count: 1,
          places: [],
          drinkPhase: "peak",
          rating: null,
        },
      ]
    : [],
  reason: null,
});
const summaryOf = (id: string, title = "What goes with lamb?"): SommelierConversationSummary => ({
  id,
  title,
  titleSource: "auto",
  pinned: false,
  createdAt: "2026-12-14T10:00:00+00:00",
  lastActivityAt: "2026-12-14T10:05:00+00:00",
});
const exchange = (q: string, a: SommelierAnswer, n: number): SavedSommelierMessage[] => [
  { id: `q${n}`, role: "user", text: q },
  { id: `a${n}`, role: "assistant", answer: a, rating: null },
];
const chat = (text: string, extra: Partial<AskSommelier> = {}): AskSommelier => ({
  messages: [{ role: "user", text }],
  questionId: QID,
  householdId: H1,
  ...extra,
});
const replayOf = (conversationId: string, text: string): HistoryBegin => ({
  state: "replay",
  conversationId,
  messageId: "a-kept",
  answer: answerOf(text),
  conversation: summaryOf(conversationId),
});

function setup(
  options: {
    /** The person's conversations and their messages; anything else is NOT_FOUND. */
    conversations?: Record<string, SavedSommelierMessage[]>;
    /** What sommelier_begin_exchange says, call by call; past the list: reserved (or NOT_FOUND, as the database). */
    begins?: Array<HistoryBegin | DomainError>;
    /** What sommelier_await_exchange says, look by look; past the list: busy. */
    watches?: Array<HistoryWatch | DomainError>;
    record?: RecordedHistoryExchange | null | "fails" | typeof NOT_A_MEMBER;
    /** The person is no longer a member when the membership is read right before the sommelier is asked. */
    removed?: boolean;
    /** Each look at a waiting question takes this long on the clock. */
    lookMs?: number;
    /** Giving a reservation back fails. */
    releaseFails?: boolean;
    /** The sommelier fails. */
    askFails?: boolean;
    /** Every budget is spent. */
    limited?: boolean;
    history?: boolean;
    /** The households the person belongs to, besides the active one (H1). */
    member?: string[];
  } = {},
) {
  const state = {
    asked: [] as AskSommelier[],
    shown: [] as unknown[],
    recorded: [] as Array<Omit<HistoryExchangeEntry, "userId">>,
    calls: [] as string[],
    legacy: [] as string[],
    slept: 0,
    clock: 0,
    memberChecks: [] as string[],
  };
  const conversations = options.conversations ?? {};
  const begins = [...(options.begins ?? [])];
  const watches = [...(options.watches ?? [])];
  const notFound = () => new DomainError("NOT_FOUND");
  const repo: SommelierHistoryRepository = {
    list: async (householdId, page) => {
      state.calls.push(`list:${householdId}:${JSON.stringify(page)}`);
      return {
        conversations: Object.keys(conversations).map((id) => summaryOf(id)),
        next: { pinned: false, activity: "2026-12-14T10:05:00.654321+00:00", id: C1 },
        total: Object.keys(conversations).length,
        retentionDays: 7,
      };
    },
    page: async (householdId, id, page) => {
      state.calls.push(`page:${householdId}:${id}:${JSON.stringify(page)}`);
      const messages = conversations[id];
      if (!messages) throw notFound();
      return { conversation: summaryOf(id), messages, nextBefore: null };
    },
    search: async (householdId, query, limit) => {
      state.calls.push(`search:${householdId}:${query}:${limit}`);
      return [{ conversation: summaryOf(C1), matchedIn: "title", snippet: null }];
    },
    begin: async (householdId, conversationId, key) => {
      state.calls.push(`begin:${householdId}:${conversationId}:${key}`);
      const next = begins.shift();
      if (next instanceof DomainError) throw next;
      if (next) return next;
      if (conversationId && !conversations[conversationId]) throw notFound();
      return { state: "reserved", token: "t1" };
    },
    member: async (householdId) => {
      state.memberChecks.push(householdId);
      return !options.removed;
    },
    watch: async (householdId, conversationId, key, ticket) => {
      state.calls.push(`watch:${householdId}:${conversationId}:${key}:${ticket}`);
      state.clock += options.lookMs ?? 0;
      const next = watches.shift();
      if (next instanceof DomainError) throw next;
      return next ?? { state: "busy" };
    },
    release: async (key, token) => {
      state.calls.push(`release:${key}:${token}`);
      if (options.releaseFails) throw Object.assign(new Error("database down"), { code: "57014" });
    },
    rename: async (householdId, id, title) => {
      state.calls.push(`rename:${householdId}:${id}:${title}`);
      if (!conversations[id]) throw notFound();
      return { ...summaryOf(id, title), titleSource: "manual" };
    },
    pin: async (householdId, id, pinned) => {
      state.calls.push(`pin:${householdId}:${id}:${pinned}`);
      if (!conversations[id]) throw notFound();
      return { ...summaryOf(id), pinned };
    },
    remove: async (householdId, id) => void state.calls.push(`remove:${householdId}:${id}`),
    removeAll: async (householdId) => {
      state.calls.push(`removeAll:${householdId}`);
      return 3;
    },
  };
  const legacy: SommelierConversationRepository = {
    current: async () => {
      state.legacy.push("current");
      return { id: "single", lastActivityAt: "2026-12-14T10:00:00Z", messages: [] };
    },
    findExchange: async () => {
      state.legacy.push("findExchange");
      return null;
    },
    clear: async () => void state.legacy.push("clear"),
    rate: async (_id, rating) => rating,
  };
  const spend = (name: string) => async () => {
    state.calls.push(`spend:${name}`);
    if (options.limited) throw new DomainError("RATE_LIMITED", undefined, { retryable: true });
  };
  const deps: SommelierChatDeps = {
    ask: async (request, observe, context) => {
      state.asked.push(request);
      state.shown.push(await context?.shown?.());
      if (options.askFails) throw new DomainError("INTERNAL", undefined, { retryable: true });
      observe.model("gpt-test");
      return answerOf("Open the Barolo.");
    },
    repo: legacy,
    record: async () => {
      state.legacy.push("record");
      return null;
    },
    userId: "u1",
    householdId: async () => H1,
    history:
      options.history === false
        ? null
        : {
            repo,
            record: async (entry) => {
              state.recorded.push(entry);
              if (options.record === "fails") throw new Error("database down");
              if (options.record !== undefined) return options.record;
              const id = entry.conversationId ?? C2;
              return {
                conversationId: id,
                messageId: "a-new",
                replayed: false,
                answer: null,
                conversation: summaryOf(id, entry.question),
              };
            },
            spendRead: spend("read"),
            spendSearch: spend("search"),
            spendKeep: spend("keep"),
            spendChange: spend("change"),
            belongsTo: async (householdId) =>
              householdId === H1 || (options.member ?? []).includes(householdId),
            sleep: async (ms) => {
              state.slept += 1;
              state.clock += ms;
            },
            now: () => state.clock,
          },
  };
  return { service: createSommelierChatService(deps), state };
}

describe("asking in the history", () => {
  it("a question that names no conversation begins a new one, kept with its reservation", async () => {
    const { service, state } = setup();
    const reply = await service.ask(chat("What goes with lamb?"));
    expect(state.recorded).toEqual([
      {
        householdId: H1,
        conversationId: null,
        questionId: QID,
        reservation: "t1",
        question: "What goes with lamb?",
        answer: answerOf("Open the Barolo."),
        model: "gpt-test",
        questionKind: "pairing",
      },
    ]);
    expect(reply.saved).toEqual({
      conversationId: C2,
      messageId: "a-new",
      householdId: H1,
      conversation: summaryOf(C2, "What goes with lamb?"),
    });
    // The budget first, then the key; nothing is read from any other conversation, nor today's single one.
    expect(state.calls).toEqual(["spend:keep", `begin:${H1}:null:${QID}`]);
    expect(state.shown).toEqual([null]);
    expect(state.legacy).toEqual([]);
  });

  it("a follow-up is kept in the conversation it names", async () => {
    const { service, state } = setup({
      conversations: { [C1]: exchange("What goes with lamb?", answerOf("The Barolo."), 1) },
    });
    const reply = await service.ask(chat("And with cheese?", { conversationId: C1 }));
    expect(state.recorded[0]).toMatchObject({
      conversationId: C1,
      question: "And with cheese?",
      reservation: "t1",
    });
    expect(reply.saved?.conversationId).toBe(C1);
    expect(state.asked).toHaveLength(1);
  });

  it("a conversation that is not the person's own is NOT_FOUND before anything is asked or paid for", async () => {
    const { service, state } = setup({ conversations: { [C1]: [] } });
    await expect(service.ask(chat("Hi", { conversationId: C2 }))).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(state.asked).toEqual([]);
    expect(state.recorded).toEqual([]);
    expect(state.calls).toEqual(["spend:keep", `begin:${H1}:${C2}:${QID}`]);
  });

  it("a key already used for another conversation is CONFLICT, before anything is asked", async () => {
    const { service, state } = setup({
      conversations: { [C1]: [] },
      begins: [new DomainError("CONFLICT")],
    });
    await expect(service.ask(chat("Hi", { conversationId: C1 }))).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(state.asked).toEqual([]);
    expect(state.recorded).toEqual([]);
  });

  it("a conversation id that is not one is VALIDATION with the history on, before anything is spent", async () => {
    const { service, state } = setup();
    for (const conversationId of ["not-an-id", 42, { id: C1 }, ""])
      await expect(service.ask(chat("Hi", { conversationId }))).rejects.toMatchObject({
        code: "VALIDATION",
      });
    expect(state.calls).toEqual([]);
    // null is "a new conversation", as left out
    await service.ask(chat("Hi", { conversationId: null }));
    expect(state.calls).toEqual(["spend:keep", `begin:${H1}:null:${QID}`]);
  });

  it("a spent keeping budget stops a question before the database or the sommelier is asked", async () => {
    const { service, state } = setup({ limited: true });
    await expect(service.ask(chat("What goes with lamb?"))).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    expect(state.calls).toEqual(["spend:keep"]);
    expect(state.asked).toEqual([]);
  });

  it("the look-back reads the conversation named, never another one", async () => {
    // Two conversations with the same last question and different wines on their cards.
    const { service, state } = setup({
      conversations: {
        [C1]: exchange("What should I open?", answerOf("This one.", VINTAGE_1), 1),
        [C2]: exchange("What should I open?", answerOf("That one.", VINTAGE_2), 2),
      },
    });
    const followUp = (conversationId: string) =>
      chat("How many of this one do I have?", {
        conversationId,
        messages: [
          { role: "user", text: "What should I open?" },
          { role: "assistant", text: "…" },
          { role: "user", text: "How many of this one do I have?" },
        ],
      });
    await service.ask(followUp(C1));
    await service.ask(followUp(C2));
    expect(state.shown).toEqual([
      { cards: [VINTAGE_1], asked: false },
      { cards: [VINTAGE_2], asked: false },
    ]);
    // One read of the named conversation per question; no list, no search, no other conversation.
    expect(state.calls.filter((c) => c.startsWith("page:") || c.startsWith("list:"))).toEqual([
      `page:${H1}:${C1}:{"limit":10}`,
      `page:${H1}:${C2}:{"limit":10}`,
    ]);
  });

  it("what the model hears is exactly what the screen sent: nothing is added from the history", async () => {
    const { service, state } = setup({
      conversations: { [C1]: exchange("Earlier question", answerOf("Earlier answer."), 1) },
    });
    const request = chat("A new one", { conversationId: C1 });
    await service.ask(request);
    expect(state.asked[0]).toBe(request);
    expect(state.asked[0]!.messages).toEqual([{ role: "user", text: "A new one" }]);
  });

  it("a question sent again is answered from what was kept: no second answer, nothing stored", async () => {
    const { service, state } = setup({ begins: [replayOf(C1, "Kept answer.")] });
    const reply = await service.ask(chat("What goes with lamb?", { conversationId: C1 }));
    expect(reply).toMatchObject({
      text: "Kept answer.",
      saved: { conversationId: C1, messageId: "a-kept", conversation: summaryOf(C1) },
    });
    expect(state.asked).toEqual([]);
    expect(state.recorded).toEqual([]);
  });

  it("the same question being answered by another request is waited for, and its answer is this one's", async () => {
    const { service, state } = setup({
      begins: [{ state: "busy", ticket: "w1" }],
      watches: [{ state: "busy" }, replayOf(C2, "Answered once.") as HistoryWatch],
    });
    const reply = await service.ask(chat("What goes with lamb?"));
    expect(reply).toMatchObject({ text: "Answered once.", saved: { conversationId: C2 } });
    expect(state.slept).toBe(2);
    expect(state.asked).toEqual([]);
    expect(state.recorded).toEqual([]);
    // It only looked, by the ticket begin gave: it never tried to reserve the question again.
    expect(state.calls).toEqual([
      "spend:keep",
      `begin:${H1}:null:${QID}`,
      `watch:${H1}:null:${QID}:w1`,
      `watch:${H1}:null:${QID}:w1`,
    ]);
  });

  it("still being answered after the wait: CONFLICT (try again), never a second answer", async () => {
    const { service, state } = setup({ begins: [{ state: "busy", ticket: "w1" }] });
    await expect(service.ask(chat("What goes with lamb?"))).rejects.toMatchObject({
      code: "CONFLICT",
      retryable: true,
      message: "That question is still being answered. Try again in a moment.",
    });
    // 250 ms, 500 ms, then every second, until the next look would pass 15 seconds of waiting.
    expect(state.slept).toBe(16);
    expect(state.clock).toBe(14_750);
    expect(state.asked).toEqual([]);
    expect(state.calls.filter((c) => c.startsWith("begin:"))).toHaveLength(1);
  });

  it("the wait is bounded by the clock: slow looks count, so it gives up sooner", async () => {
    const { service, state } = setup({ begins: [{ state: "busy", ticket: "w1" }], lookMs: 2_000 });
    await expect(service.ask(chat("What goes with lamb?"))).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(state.slept).toBe(6);
    expect(state.asked).toEqual([]);
  });

  // Second review of #271, finding 2: the three requests of the race. One answers the question, one waits for it,
  // and "delete all" (or a delete of its conversation) takes the reservation of the first in between. The waiting one
  // must end: were it to reserve again, it would ask the sommelier and begin the deleted history anew.
  it("the request it waited for lost its reservation (a delete meanwhile): it ends, asks nothing and keeps nothing", async () => {
    const { service, state } = setup({
      begins: [{ state: "busy", ticket: "w1" }],
      watches: [{ state: "busy" }, { state: "gone" }],
    });
    await expect(service.ask(chat("What goes with lamb?"))).rejects.toMatchObject({
      code: "CONFLICT",
      retryable: true,
      message: "That question was not answered. Ask it again.",
    });
    expect(state.asked).toEqual([]);
    expect(state.recorded).toEqual([]);
    expect(state.calls.filter((c) => c.startsWith("begin:"))).toHaveLength(1);
    expect(state.calls.some((c) => c.startsWith("release:"))).toBe(false);
  });

  it("the household the wait looks in is the request's own, and its conversation the one named", async () => {
    const { service, state } = setup({
      conversations: { [C1]: [] },
      begins: [{ state: "busy", ticket: "w1" }],
      watches: [replayOf(C1, "Answered once.") as HistoryWatch],
    });
    await service.ask(chat("And with it?", { conversationId: C1 }));
    expect(state.calls).toContain(`watch:${H1}:${C1}:${QID}:w1`);
  });

  it("a sommelier that fails gives the reservation back, so a retry need not wait", async () => {
    const { service, state } = setup({ askFails: true });
    await expect(service.ask(chat("What goes with lamb?"))).rejects.toMatchObject({
      code: "INTERNAL",
    });
    expect(state.calls).toEqual(["spend:keep", `begin:${H1}:null:${QID}`, `release:${QID}:t1`]);
    expect(state.recorded).toEqual([]);
  });

  it("the same question stored twice at once: the answer kept first is the answer", async () => {
    const { service } = setup({
      record: {
        conversationId: C1,
        messageId: "a-first",
        replayed: true,
        answer: answerOf("Kept first."),
        conversation: summaryOf(C1),
      },
    });
    const reply = await service.ask(chat("What goes with lamb?"));
    expect(reply).toMatchObject({ text: "Kept first.", saved: { messageId: "a-first" } });
  });

  it("an answer that could not be kept is still given, and says it was not kept", async () => {
    for (const record of [null, "fails"] as const) {
      const { service } = setup({ record });
      const reply = await service.ask(chat("What goes with lamb?"));
      expect(reply).toMatchObject({ text: "Open the Barolo.", saved: null });
    }
  });

  // Second review of #271, finding 4: the keeper returns null for every refusal it does not throw (the
  // conversation deleted meanwhile, the reservation gone, a key kept elsewhere, the database step missing).
  it("an answer not kept gives the reservation back, whether keeping failed or was refused (null)", async () => {
    for (const record of ["fails", null] as const) {
      const { service, state } = setup({ record });
      const reply = await service.ask(chat("What goes with lamb?"));
      expect(reply).toMatchObject({ saved: null });
      expect(state.calls.at(-1)).toBe(`release:${QID}:t1`);
    }
  });

  it("an answer kept gives nothing back: the reservation went with it", async () => {
    const { service, state } = setup();
    await service.ask(chat("What goes with lamb?"));
    expect(state.calls.some((c) => c.startsWith("release:"))).toBe(false);
  });

  // M3: a reservation that could not be given back is logged, by step only (no ids, no words); the answer stands.
  it("a reservation that could not be given back is logged with its step, and the person still gets the answer", async () => {
    const { service } = setup({ record: null, releaseFails: true });
    expect(await service.ask(chat("What goes with lamb?"))).toMatchObject({ saved: null });
    expect(logged).toEqual([{ event: "sommelier_release_failed", fields: { step: "not_kept" } }]);
    const failing = setup({ askFails: true, releaseFails: true });
    await expect(failing.service.ask(chat("What goes with lamb?"))).rejects.toMatchObject({
      code: "INTERNAL",
    });
    expect(logged.at(-1)).toEqual({
      event: "sommelier_release_failed",
      fields: { step: "unanswered" },
    });
  });

  // Third review of #271, H2: a draft of before a switch of household elsewhere. Its first question would begin a
  // conversation in the other household, with the other cellar as context.
  it("a question for a household that is no longer the active one is CONFLICT before anything is spent or asked", async () => {
    for (const householdId of [H_OTHER, undefined, "h1", 42]) {
      const { service, state } = setup({ member: [H_OTHER] });
      await expect(
        service.ask(chat("What goes with lamb?", { householdId })),
      ).rejects.toMatchObject(
        householdId === H_OTHER
          ? {
              code: "CONFLICT",
              message: "Your household changed since this was shown. It is shown again.",
            }
          : { code: "VALIDATION" },
      );
      expect(state.calls).toEqual([]);
      expect(state.asked).toEqual([]);
      expect(state.recorded).toEqual([]);
    }
  });

  it("every answer says the household it was asked in, kept or replayed, so a screen can drop another's", async () => {
    const fresh = await setup().service.ask(chat("What goes with lamb?"));
    expect(fresh.saved).toMatchObject({ householdId: H1 });
    const replayed = await setup({ begins: [replayOf(C1, "Kept answer.")] }).service.ask(
      chat("What goes with lamb?", { conversationId: C1 }),
    );
    expect(replayed.saved).toMatchObject({ householdId: H1 });
  });

  // H3: removed from the household between the page and the question. The membership is read again right before
  // the sommelier is asked: no answer, nothing paid, the key given back.
  it("a person removed before the sommelier is asked gets FORBIDDEN: no model call, nothing kept", async () => {
    const { service, state } = setup({ removed: true });
    await expect(service.ask(chat("What goes with lamb?"))).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "You are no longer a member of this household. Nothing was kept.",
    });
    expect(state.memberChecks).toEqual([H1]);
    expect(state.asked).toEqual([]);
    expect(state.recorded).toEqual([]);
    expect(state.calls.at(-1)).toBe(`release:${QID}:t1`);
  });

  // H3: removed while the sommelier was answering. Keeping is refused as not_a_member: that is not a storage
  // failure, and the answer about the other household's cellar is withheld.
  it("a person removed while the sommelier answered is not given the answer: FORBIDDEN, the key given back", async () => {
    const { service, state } = setup({ record: NOT_A_MEMBER });
    await expect(service.ask(chat("What goes with lamb?"))).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(state.asked).toHaveLength(1);
    expect(state.calls.at(-1)).toBe(`release:${QID}:t1`);
  });

  it("Tonight, and a question without an id, keep nothing, read nothing and spend nothing", async () => {
    const { service, state } = setup();
    await service.ask({ ...chat("Steak"), mode: "tonight" });
    await service.ask({ messages: [{ role: "user", text: "Hi" }] });
    expect(state.calls).toEqual([]);
    expect(state.recorded).toEqual([]);
  });

  it("a screen from before the switch finds no single conversation to continue or to delete", async () => {
    const { service, state } = setup();
    expect(await service.current()).toEqual({ conversation: null });
    await service.clear();
    expect(state.legacy).toEqual([]);
    expect(state.calls).toEqual([]);
  });
});

describe("the history itself never asks the sommelier", () => {
  it("lists a page and hands out an unreadable cursor that comes back as the same row", async () => {
    const { service, state } = setup({ conversations: { [C1]: [] } });
    const page = await service.conversations({ limit: 30 });
    expect(page).toMatchObject({ householdId: H1, total: 1, retentionDays: 7 });
    expect(page.conversations).toEqual([summaryOf(C1)]);
    expect(page.next).not.toContain(C1);
    await service.conversations({ cursor: page.next! });
    expect(state.calls).toEqual([
      "spend:read",
      `list:${H1}:{"limit":30}`,
      "spend:read",
      `list:${H1}:{"after":{"pinned":false,"activity":"2026-12-14T10:05:00.654321+00:00","id":"${C1}"}}`,
    ]);
    expect(state.asked).toEqual([]);
  });

  it("a cursor that is not one of ours is refused", () => {
    const good = encodeHistoryCursor({
      pinned: true,
      activity: "2026-12-14T10:05:00+00:00",
      id: C1,
    });
    expect(decodeHistoryCursor(good)).toEqual({
      pinned: true,
      activity: "2026-12-14T10:05:00+00:00",
      id: C1,
    });
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    for (const bad of [
      "x",
      "",
      encode({}),
      encode([true, "2026-12-14T10:05:00+00:00"]),
      encode(["yes", "2026-12-14T10:05:00+00:00", C1]),
      encode([true, "yesterday", C1]),
      encode([true, "2026-12-14T10:05:00+00:00", "1; drop table"]),
    ])
      expect(() => decodeHistoryCursor(bad), bad).toThrowError(DomainError);
  });

  it("opens, searches, renames, pins and deletes without one question to the sommelier", async () => {
    const { service, state } = setup({
      conversations: { [C1]: exchange("What goes with lamb?", answerOf("The Barolo."), 1) },
    });
    const page = await service.conversation(C1, { before: 40, limit: 20 });
    expect(page).toMatchObject({ householdId: H1 });
    expect(page.messages).toHaveLength(2);
    const found = await service.search({ q: "lamb", limit: 20, householdId: H1 });
    expect(found).toMatchObject({ householdId: H1 });
    expect(found.results).toHaveLength(1);
    expect(await service.update(C1, { title: "Lamb", ...SHOWN })).toMatchObject({
      title: "Lamb",
      titleSource: "manual",
    });
    expect(await service.update(C1, { pinned: true, ...SHOWN })).toMatchObject({ pinned: true });
    // One change per request: both at once is refused, and nothing is changed.
    await expect(
      service.update(C1, { title: "Both", pinned: false, ...SHOWN }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await service.remove(C1, SHOWN);
    expect(await service.removeAll(SHOWN)).toEqual({ deleted: 3 });
    expect(state.asked).toEqual([]);
    expect(state.recorded).toEqual([]);
    expect(state.calls).toEqual([
      "spend:read",
      `page:${H1}:${C1}:{"before":40,"limit":20}`,
      "spend:search",
      `search:${H1}:lamb:20`,
      "spend:change",
      `rename:${H1}:${C1}:Lamb`,
      "spend:change",
      `pin:${H1}:${C1}:true`,
      "spend:change",
      "spend:change",
      `remove:${H1}:${C1}`,
      "spend:change",
      `removeAll:${H1}`,
    ]);
  });

  it("a delete confirmed in another household the person belongs to is CONFLICT: nothing is deleted", async () => {
    const { service, state } = setup({ conversations: { [C1]: [] }, member: [H_OTHER] });
    const there = { householdId: H_OTHER };
    await expect(service.remove(C1, there)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(service.removeAll(there)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.calls.filter((c) => c.startsWith("remove"))).toEqual([]);
  });

  // H2: the list, a later page, a conversation and a search are of the household the screen shows; switched
  // elsewhere meanwhile, the answer is CONFLICT, never rows of the other household.
  it("a read for a household that is no longer the active one is CONFLICT: no rows of the other are read", async () => {
    const { service, state } = setup({ conversations: { [C1]: [] }, member: [H_OTHER] });
    const scope = {
      code: "CONFLICT",
      message: "Your household changed since this was shown. It is shown again.",
    };
    await expect(service.conversations({ householdId: H_OTHER })).rejects.toMatchObject(scope);
    await expect(
      service.conversations({ householdId: H_OTHER, cursor: "x" }),
    ).rejects.toMatchObject(scope);
    await expect(service.conversation(C1, { householdId: H_OTHER })).rejects.toMatchObject(scope);
    await expect(
      service.search({ q: "lamb", limit: 20, householdId: H_OTHER }),
    ).rejects.toMatchObject(scope);
    await expect(service.update(C1, { pinned: true, householdId: H_OTHER })).rejects.toMatchObject(
      scope,
    );
    expect(state.calls.filter((c) => !c.startsWith("spend:"))).toEqual([]);
    // Without an expected household (the first page of a screen just drawn) the list is of the active one.
    expect(await service.conversations({})).toMatchObject({ householdId: H1 });
  });

  it("a household the person has left can be named, to erase what they kept there", async () => {
    const { service, state } = setup({ conversations: { [C1]: [] } });
    const left = { householdId: H_OTHER };
    await service.remove(C1, left);
    expect(await service.removeAll(left)).toEqual({ deleted: 3 });
    expect(state.calls.filter((c) => c.startsWith("remove"))).toEqual([
      `remove:${H_OTHER}:${C1}`,
      `removeAll:${H_OTHER}`,
    ]);
  });

  it("someone else's conversation is NOT_FOUND to open, rename and pin", async () => {
    const { service } = setup({ conversations: { [C1]: [] } });
    await expect(service.conversation(C2, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.update(C2, { title: "Mine now", ...SHOWN })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(service.update(C2, { pinned: true, ...SHOWN })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("a spent budget stops a read, a search or a change before the database is asked", async () => {
    const { service, state } = setup({ conversations: { [C1]: [] }, limited: true });
    await expect(service.conversations({})).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(service.conversation(C1, {})).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(service.search({ q: "lamb", householdId: H1 })).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    await expect(service.update(C1, { pinned: true, ...SHOWN })).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    await expect(service.remove(C1, SHOWN)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(service.removeAll(SHOWN)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(state.calls).toEqual([
      "spend:read",
      "spend:read",
      "spend:search",
      "spend:change",
      "spend:change",
      "spend:change",
    ]);
  });

  it("the history's code cannot reach a model: it imports neither the sommelier nor the AI gateway", () => {
    const root = path.resolve(import.meta.dirname, "../..");
    for (const file of [
      "server/privileged/sommelier-history.ts",
      "app/api/v1/sommelier/conversations/route.ts",
      "app/api/v1/sommelier/conversations/[id]/route.ts",
      "app/api/v1/sommelier/conversations/search/route.ts",
    ]) {
      const source = fs.readFileSync(path.join(root, file), "utf8");
      expect(source, file).not.toMatch(/from "@\/server\/ai/);
      expect(source, file).not.toMatch(/sommelier\/service"|sommelier\/intelligence"/);
    }
  });
});

describe("with the switch off", () => {
  it("there is no history: every history method is NOT_FOUND, and the routes' first check says so", async () => {
    const { service, state } = setup({ history: false });
    expect(() => service.requireHistory()).toThrowError(
      expect.objectContaining({ code: "NOT_FOUND" }),
    );
    const calls: Array<() => Promise<unknown>> = [
      () => service.conversations({}),
      () => service.conversation(C1, {}),
      () => service.search({ q: "lamb", householdId: H1 }),
      () => service.update(C1, { pinned: true, ...SHOWN }),
      () => service.remove(C1, SHOWN),
      () => service.removeAll(SHOWN),
    ];
    for (const call of calls) {
      // Thrown synchronously or as a rejection: either way nothing is read.
      await expect((async () => call())()).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect(state.calls).toEqual([]);
  });

  it("with the switch on, the routes' first check passes", () => {
    const { service } = setup();
    expect(() => service.requireHistory()).not.toThrow();
  });

  it("a question goes to the one conversation of before; any `conversationId` in it is ignored, as before", async () => {
    for (const conversationId of [C1, "not-an-id", null, 42]) {
      const { service, state } = setup({ history: false });
      const reply = await service.ask(chat("What goes with lamb?", { conversationId }));
      expect(reply.saved).toBeNull();
      // (this test's sommelier always looks back, which reads the one conversation: "current")
      expect(state.legacy).toEqual(["findExchange", "current", "record"]);
      expect(state.calls).toEqual([]);
      expect(state.recorded).toEqual([]);
    }
    const { service, state } = setup({ history: false });
    expect(await service.current()).toMatchObject({ conversation: { id: "single" } });
    await service.clear();
    expect(state.legacy).toEqual(["current", "clear"]);
  });
});
