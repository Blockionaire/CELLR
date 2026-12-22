import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  drinkAnnotation,
  KEPT_ANSWER_BYTES_MAX,
  interactiveFor,
  whereAnnotation,
  type AskSommelier,
  type CellarItem,
  type SommelierAnswer,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { createSommelierChatService } from "./conversation";
import { createSommelierConversationRepository } from "./repository";
import type { ExchangeEntry, RecordedExchange } from "./types";

/**
 * KEPT ANSWERS AND THE `interactive` PART (blueprint §3.2). Three kinds of kept answer exist once the switch has been
 * on: one from before it (no part), one with a sound part, and one whose part is no longer sound (a later version,
 * a damaged row). All three stay in the conversation and are drawn; the third without its part. A question sent
 * again with its id gets the kept answer back in all three: it is never asked, or paid for, a second time because of
 * this part. Checked at every place a kept answer is read or replayed.
 */

const service = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/privileged/client", () => ({ createServiceClient: () => service }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn(), logWarn: vi.fn() }));
const { recordSommelierExchange } = await import("@/server/privileged/sommelier-conversations");

const QID = "6f1c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const item: CellarItem = {
  vintageId: "7000aaee-0000-4000-8000-000000000000",
  wineId: "w1",
  producer: "Antinori",
  wineName: "Tignanello",
  type: "red",
  year: 2018,
  region: "Tuscany",
  countryCode: "IT",
  count: 3,
  places: ["Fridge"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: {
    source: "ai",
    reliable: true,
    uncertain: false,
    phase: "peak",
    from: 2024,
    until: 2032,
    urgency: 5,
    yearsUntilOpen: null,
    yearsLeft: 6,
    position: 0.4,
  },
};
const PART = interactiveFor([item], {
  annotations: [
    {
      vintageId: item.vintageId,
      drink: drinkAnnotation(item.drink),
      serving: null,
      reserved: null,
      where: whereAnnotation(item),
    },
  ],
  now: new Date("2026-12-01T12:00:00.000Z"),
})!;
const OLD: SommelierAnswer = {
  source: "ai",
  text: "Open the Tignanello.",
  basic: null,
  bottles: [],
  reason: null,
};
/** The three kinds of kept answer, as the database holds them, and what each comes back as. */
const KINDS: Array<[string, unknown, SommelierAnswer]> = [
  ["from before the switch (no part)", OLD, OLD],
  ["with a sound part", { ...OLD, interactive: PART }, { ...OLD, interactive: PART }],
  ["with a part of a later version", { ...OLD, interactive: { ...PART, v: 2, extra: "x" } }, OLD],
  [
    "with a damaged part",
    { ...OLD, interactive: { ...PART, wines: [{ vintageId: item.vintageId, stock: "many" }] } },
    OLD,
  ],
  ["with a part that is null", { ...OLD, interactive: null }, OLD],
  [
    "with one damaged wine beside a sound one (only the sound one comes back)",
    {
      ...OLD,
      interactive: {
        ...PART,
        wines: [
          ...PART.wines,
          { vintageId: "00000000-0000-4000-8000-000000000002", stock: "many" },
        ],
      },
    },
    { ...OLD, interactive: PART },
  ],
];

/**
 * The database as the person's client sees it: one conversation, its messages, its ratings. `before0084`: the
 * messages have no `client_key` column yet (a query naming it fails as PostgREST does).
 */
function fakeDb(messages: Array<Record<string, unknown>>, before0084 = false) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    sommelier_conversations: [
      { id: "c1", household_id: "h1", last_activity_at: "2026-12-01T12:00:00.000Z" },
    ],
    sommelier_messages: messages,
    sommelier_feedback: [],
  };
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    let error: { code: string } | null = null;
    const missing = (column: string) => {
      if (before0084 && table === "sommelier_messages" && column.includes("client_key"))
        error = { code: "42703" };
    };
    const query = {
      select: (columns: string) => {
        missing(columns);
        return query;
      },
      eq: (column: string, value: unknown) => {
        missing(column);
        rows = rows.filter((r) => r[column] === value);
        return query;
      },
      is: (column: string, value: null) => {
        missing(column);
        rows = rows.filter((r) => (r[column] ?? null) === value);
        return query;
      },
      order: () => query,
      maybeSingle: async () =>
        error ? { data: null, error } : { data: rows[0] ?? null, error: null },
      then: (
        resolve: (value: { data: typeof rows | null; error: { code: string } | null }) => unknown,
      ) =>
        Promise.resolve(error ? { data: null, error } : { data: rows, error: null }).then(resolve),
    };
    return query;
  };
  return { from } as unknown as Db;
}
const exchange = (stored: unknown) => [
  { id: "q0", conversation_id: "c1", role: "user", content: "Earlier?", reply_to: null },
  { id: "a0", conversation_id: "c1", role: "assistant", answer: OLD, reply_to: "q0" },
  { id: QID, conversation_id: "c1", role: "user", content: "And now?", reply_to: null },
  { id: "a1", conversation_id: "c1", role: "assistant", answer: stored, reply_to: QID },
];

describe("the kept conversation as it is read", () => {
  for (const [name, stored, drawn] of KINDS)
    it(`an answer ${name} stays, with its question`, async () => {
      const repo = createSommelierConversationRepository(fakeDb(exchange(stored)));
      const conversation = await repo.current("h1");
      expect(conversation?.messages).toEqual([
        { id: "q0", role: "user", text: "Earlier?" },
        { id: "a0", role: "assistant", answer: OLD, rating: null },
        { id: QID, role: "user", text: "And now?" },
        { id: "a1", role: "assistant", answer: drawn, rating: null },
      ]);
    });

  it("an answer that cannot be drawn at all is still left out with its question, as before", async () => {
    const repo = createSommelierConversationRepository(
      fakeDb(exchange({ ...OLD, source: "elsewhere", interactive: PART })),
    );
    expect((await repo.current("h1"))?.messages.map((m) => m.id)).toEqual(["q0", "a0"]);
  });
});

// Since 0084 a question is found by its key (client_key), never by the id alone: where somebody else's message had
// that id already, the database gave the question an id of its own (second review of #271, finding 3).
describe("a question is found and shown by its key, whatever its id", () => {
  const underOwnId = (stored: unknown) => [
    {
      id: "q0",
      conversation_id: "c1",
      role: "user",
      content: "Earlier?",
      reply_to: null,
      client_key: "k0",
    },
    { id: "a0", conversation_id: "c1", role: "assistant", answer: OLD, reply_to: "q0" },
    {
      id: "q-own",
      conversation_id: "c1",
      role: "user",
      content: "And now?",
      reply_to: null,
      client_key: QID,
    },
    { id: "a1", conversation_id: "c1", role: "assistant", answer: stored, reply_to: "q-own" },
  ];

  it("a question kept under an id of the database's own is found by its key: the retry is not asked again", async () => {
    const repo = createSommelierConversationRepository(fakeDb(underOwnId(OLD)));
    expect(await repo.findExchange("h1", QID)).toEqual({
      conversationId: "c1",
      messageId: "a1",
      answer: OLD,
    });
  });

  it("and shown under its key: the id it was given instead says nothing", async () => {
    const repo = createSommelierConversationRepository(fakeDb(underOwnId(OLD)));
    expect((await repo.current("h1"))?.messages.map((m) => m.id)).toEqual(["k0", "a0", QID, "a1"]);
  });

  it("the id alone finds no question that has a key of its own", async () => {
    const repo = createSommelierConversationRepository(fakeDb(underOwnId(OLD)));
    expect(await repo.findExchange("h1", "q-own")).toBeNull();
  });

  it("a question kept before 0084 (no key) is found by its id, as the app of before did", async () => {
    const repo = createSommelierConversationRepository(fakeDb(exchange(OLD)));
    expect((await repo.findExchange("h1", QID))?.messageId).toBe("a1");
  });

  it("on a database without 0084 (no key column) the id is the key: found, and shown, as before", async () => {
    const repo = createSommelierConversationRepository(fakeDb(exchange(OLD), true));
    expect((await repo.findExchange("h1", QID))?.messageId).toBe("a1");
    expect((await repo.current("h1"))?.messages.map((m) => m.id)).toEqual(["q0", "a0", QID, "a1"]);
  });
});

describe("a question sent again gets its kept answer back", () => {
  for (const [name, stored, drawn] of KINDS)
    it(`${name}: found by its id, never asked or kept a second time`, async () => {
      const repo = createSommelierConversationRepository(fakeDb(exchange(stored)));
      expect(await repo.findExchange("h1", QID)).toEqual({
        conversationId: "c1",
        messageId: "a1",
        answer: drawn,
      });
      const asked: AskSommelier[] = [];
      const recorded: unknown[] = [];
      const chat = createSommelierChatService({
        ask: async (request) => {
          asked.push(request);
          return OLD;
        },
        repo,
        record: async (entry) => {
          recorded.push(entry);
          return null;
        },
        userId: "u1",
        householdId: async () => "h1",
      });
      const reply = await chat.ask({
        messages: [{ role: "user", text: "And now?" }],
        questionId: QID,
      });
      expect(reply).toEqual({ ...drawn, saved: { conversationId: "c1", messageId: "a1" } });
      expect(asked).toEqual([]);
      expect(recorded).toEqual([]);
    });

  for (const [name, stored, drawn] of KINDS)
    it(`${name}: a repository that hands it over unchecked is still checked on replay`, async () => {
      const chat = createSommelierChatService({
        ask: async () => {
          throw new Error("asked again");
        },
        repo: {
          current: async () => null,
          findExchange: async () => ({
            conversationId: "c1",
            messageId: "a1",
            answer: stored as SommelierAnswer,
          }),
          clear: async () => {},
          rate: async () => null,
        },
        record: async () => null,
        userId: "u1",
        householdId: async () => "h1",
      });
      const reply = await chat.ask({ messages: [{ role: "user", text: "x" }], questionId: QID });
      expect(reply).toEqual({ ...drawn, saved: { conversationId: "c1", messageId: "a1" } });
    });
});

describe("the same question twice at once: the one kept first is the answer", () => {
  beforeEach(() => service.rpc.mockReset());
  const entry: ExchangeEntry = {
    userId: "u1",
    householdId: "h1",
    questionId: QID,
    question: "And now?",
    answer: { ...OLD, interactive: PART },
    model: "chat-model",
    questionKind: "general",
  };

  for (const [name, stored, drawn] of KINDS)
    it(`${name}: what the database hands back is checked`, async () => {
      service.rpc.mockResolvedValue({
        data: { conversationId: "c1", messageId: "a1", replayed: true, answer: stored },
        error: null,
      });
      const kept = await recordSommelierExchange(entry);
      expect(kept).toEqual({
        conversationId: "c1",
        messageId: "a1",
        replayed: true,
        answer: drawn,
      });
      // The answer is written as it was given: the part is not taken off on the way in.
      expect(service.rpc.mock.calls[0]![1]).toMatchObject({ p_answer: entry.answer });

      const chat = createSommelierChatService({
        ask: async () => ({ ...OLD, text: "A second answer." }),
        repo: {
          current: async () => null,
          findExchange: async () => null,
          clear: async () => {},
          rate: async () => null,
        },
        // A recorder that hands the kept answer over unchecked.
        record: async (): Promise<RecordedExchange> => ({
          conversationId: "c1",
          messageId: "a1",
          replayed: true,
          answer: stored as SommelierAnswer,
        }),
        userId: "u1",
        householdId: async () => "h1",
      });
      expect(
        await chat.ask({ messages: [{ role: "user", text: "And now?" }], questionId: QID }),
      ).toEqual({ ...drawn, saved: { conversationId: "c1", messageId: "a1" } });
    });
});

/** The later changes to sommelier_messages, statement by statement: the question's own key (0084), nothing else. */
const ALLOWED_MESSAGE_CHANGES: Record<string, string[]> = {
  "20270103000084_sommelier_multi_conversations.sql": [
    "alter table public.sommelier_messages add column client_key uuid;",
  ],
};

describe("the limit the part is held to is the one the kept conversation's write enforces", () => {
  const migrations = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
  const answerCheck = /octet_length\(answer::text\)\s*<=\s*(\d+)/g;

  it("KEPT_ANSWER_BYTES_MAX is the number in the database's check on a kept answer (migration 0046)", () => {
    const sql = fs.readFileSync(
      path.join(migrations, "20261123000046_sommelier_conversations.sql"),
      "utf8",
    );
    const limits = [...sql.matchAll(answerCheck)].map((m) => Number(m[1]));
    expect(limits).toEqual([KEPT_ANSWER_BYTES_MAX]);
  });

  it("no later migration changes that check (a new limit must be a new constant here too)", () => {
    const later = fs
      .readdirSync(migrations)
      .filter((f) => f.endsWith(".sql") && f > "20261123000046_sommelier_conversations.sql");
    for (const file of later) {
      const sql = fs.readFileSync(path.join(migrations, file), "utf8");
      expect(sql.match(answerCheck), file).toBeNull();
      // Every later change to the table is named here, one by one: none may touch the answer or its check.
      const changes = sql.match(/alter\s+table\s+(public\.)?sommelier_messages[^;]*;/gi) ?? [];
      expect(changes, file).toEqual(ALLOWED_MESSAGE_CHANGES[file] ?? []);
    }
  });
});
