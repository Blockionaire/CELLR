import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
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
import type {
  HistoryExchangeEntry,
  RecordedHistoryExchange,
  SommelierConversationRepository,
  SommelierHistoryRepository,
} from "./types";

/**
 * THE CHAT SERVICE WITH A HISTORY (switch `sommelier_conversations`, migration 0069). What these tests hold:
 *  - a question lands in the conversation it names, a question that names none begins a new one;
 *  - the conversation is checked before the sommelier is asked: one that is not the person's own costs nothing;
 *  - the server's look-back reads the conversation named and no other (context isolation);
 *  - a question sent again is answered from what was kept, without a second answer;
 *  - opening, listing, searching, renaming, pinning and deleting never ask the sommelier anything;
 *  - with the switch off none of this exists, and the one conversation of 0046 works as before.
 */

const QID = "6f1c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const C1 = "11111111-1111-4111-8111-111111111111";
const C2 = "22222222-2222-4222-8222-222222222222";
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
  ...extra,
});

function setup(
  options: {
    /** The person's conversations and their messages; anything else is NOT_FOUND. */
    conversations?: Record<string, SavedSommelierMessage[]>;
    kept?: Awaited<ReturnType<SommelierHistoryRepository["findExchange"]>>;
    record?: RecordedHistoryExchange | null | "fails";
    limited?: boolean;
    history?: boolean;
  } = {},
) {
  const state = {
    asked: [] as AskSommelier[],
    shown: [] as unknown[],
    recorded: [] as Array<Omit<HistoryExchangeEntry, "userId">>,
    calls: [] as string[],
    legacy: [] as string[],
  };
  const conversations = options.conversations ?? {};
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
    findExchange: async (householdId, questionId) => {
      state.calls.push(`find:${householdId}:${questionId}`);
      return options.kept ?? null;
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
    remove: async (id) => void state.calls.push(`remove:${id}`),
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
      observe.model("gpt-test");
      return answerOf("Open the Barolo.");
    },
    repo: legacy,
    record: async () => {
      state.legacy.push("record");
      return null;
    },
    userId: "u1",
    householdId: async () => "h1",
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
            spendSearch: spend("search"),
            spendChange: spend("change"),
          },
  };
  return { service: createSommelierChatService(deps), state };
}

describe("asking in the history", () => {
  it("a question that names no conversation begins a new one, and the reply says which", async () => {
    const { service, state } = setup();
    const reply = await service.ask(chat("What goes with lamb?"));
    expect(state.recorded).toEqual([
      {
        householdId: "h1",
        conversationId: null,
        questionId: QID,
        question: "What goes with lamb?",
        answer: answerOf("Open the Barolo."),
        model: "gpt-test",
        questionKind: "pairing",
      },
    ]);
    expect(reply.saved).toEqual({
      conversationId: C2,
      messageId: "a-new",
      conversation: summaryOf(C2, "What goes with lamb?"),
    });
    // Nothing is read from any other conversation to answer it, and today's single conversation is not touched.
    expect(state.calls).toEqual([`find:h1:${QID}`]);
    expect(state.shown).toEqual([null]);
    expect(state.legacy).toEqual([]);
  });

  it("a follow-up is kept in the conversation it names", async () => {
    const { service, state } = setup({
      conversations: { [C1]: exchange("What goes with lamb?", answerOf("The Barolo."), 1) },
    });
    const reply = await service.ask(chat("And with cheese?", { conversationId: C1 }));
    expect(state.recorded[0]).toMatchObject({ conversationId: C1, question: "And with cheese?" });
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
    expect(state.calls.filter((c) => !c.startsWith("find:"))).toEqual([
      `page:h1:${C1}:{"limit":10}`,
      `page:h1:${C2}:{"limit":10}`,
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
    const { service, state } = setup({
      kept: {
        conversationId: C1,
        messageId: "a1",
        answer: answerOf("Kept answer."),
        conversation: summaryOf(C1),
      },
    });
    const reply = await service.ask(chat("What goes with lamb?", { conversationId: C2 }));
    expect(reply).toMatchObject({
      text: "Kept answer.",
      saved: { conversationId: C1, messageId: "a1", conversation: summaryOf(C1) },
    });
    expect(state.asked).toEqual([]);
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

  it("Tonight, and a question without an id, keep nothing and read nothing", async () => {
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
    expect(page).toMatchObject({ total: 1, retentionDays: 7 });
    expect(page.conversations).toEqual([summaryOf(C1)]);
    expect(page.next).not.toContain(C1);
    await service.conversations({ cursor: page.next! });
    expect(state.calls).toEqual([
      'list:h1:{"limit":30}',
      `list:h1:{"after":{"pinned":false,"activity":"2026-12-14T10:05:00.654321+00:00","id":"${C1}"}}`,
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
    expect((await service.conversation(C1, { before: 40, limit: 20 })).messages).toHaveLength(2);
    expect((await service.search("lamb", 20)).results).toHaveLength(1);
    expect(await service.update(C1, { title: "Lamb" })).toMatchObject({
      title: "Lamb",
      titleSource: "manual",
    });
    expect(await service.update(C1, { pinned: true })).toMatchObject({ pinned: true });
    expect(await service.update(C1, { title: "Both", pinned: false })).toMatchObject({
      pinned: false,
    });
    await service.remove(C1);
    expect(await service.removeAll()).toEqual({ deleted: 3 });
    expect(state.asked).toEqual([]);
    expect(state.recorded).toEqual([]);
    expect(state.calls).toEqual([
      `page:h1:${C1}:{"before":40,"limit":20}`,
      "spend:search",
      "search:h1:lamb:20",
      "spend:change",
      `rename:h1:${C1}:Lamb`,
      "spend:change",
      `pin:h1:${C1}:true`,
      "spend:change",
      `rename:h1:${C1}:Both`,
      `pin:h1:${C1}:false`,
      "spend:change",
      `remove:${C1}`,
      "spend:change",
      "removeAll:h1",
    ]);
  });

  it("someone else's conversation is NOT_FOUND to open, rename and pin", async () => {
    const { service } = setup({ conversations: { [C1]: [] } });
    await expect(service.conversation(C2, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.update(C2, { title: "Mine now" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(service.update(C2, { pinned: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a spent budget stops a search or a change before the database is asked", async () => {
    const { service, state } = setup({ conversations: { [C1]: [] }, limited: true });
    await expect(service.search("lamb")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(service.update(C1, { pinned: true })).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    await expect(service.remove(C1)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(service.removeAll()).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(state.calls).toEqual(["spend:search", "spend:change", "spend:change", "spend:change"]);
  });

  it("the history's code cannot reach a model: it imports neither the sommelier nor the AI gateway", () => {
    const root = path.resolve(import.meta.dirname, "../..");
    for (const file of [
      "server/sommelier/history-repository.ts",
      "app/api/v1/sommelier/conversations/route.ts",
      "app/api/v1/sommelier/conversations/[id]/route.ts",
    ]) {
      const source = fs.readFileSync(path.join(root, file), "utf8");
      expect(source, file).not.toMatch(/from "@\/server\/ai/);
      expect(source, file).not.toMatch(/sommelier\/service"|sommelier\/intelligence"/);
    }
  });
});

describe("with the switch off", () => {
  it("there is no history: every history method is NOT_FOUND", async () => {
    const { service, state } = setup({ history: false });
    const calls: Array<() => Promise<unknown>> = [
      () => service.conversations({}),
      () => service.conversation(C1, {}),
      () => service.search("lamb"),
      () => service.update(C1, { pinned: true }),
      () => service.remove(C1),
      () => service.removeAll(),
    ];
    for (const call of calls) {
      // Thrown synchronously or as a rejection: either way nothing is read.
      await expect((async () => call())()).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect(state.calls).toEqual([]);
  });

  it("a question goes to the one conversation of before, a `conversationId` in it is ignored", async () => {
    const { service, state } = setup({ history: false });
    const reply = await service.ask(chat("What goes with lamb?", { conversationId: C1 }));
    expect(reply.saved).toBeNull();
    // (this test's sommelier always looks back, which reads the one conversation: "current")
    expect(state.legacy).toEqual(["findExchange", "current", "record"]);
    expect(state.calls).toEqual([]);
    expect(state.recorded).toEqual([]);
    expect(await service.current()).toMatchObject({ conversation: { id: "single" } });
    await service.clear();
    expect(state.legacy).toEqual(["findExchange", "current", "record", "current", "clear"]);
  });
});
