import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/clients";
import { createSommelierHistoryRepository } from "./history-repository";

/**
 * THE HISTORY'S REPOSITORY (migration 0069). Every read and change is one of the database's own functions, called as
 * the signed-in person; the repository adds nothing to who may see what. What these tests hold: the right function
 * with the right arguments, nothing else (no table is read directly, no second call), and that what comes back is
 * checked before it is shown.
 */

const service = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/privileged/client", () => ({ createServiceClient: () => service }));
const logError = vi.hoisted(() => vi.fn());
vi.mock("@/server/log", () => ({ logError, logInfo: vi.fn(), logWarn: vi.fn() }));
const { recordSommelierHistoryExchange } =
  await import("@/server/privileged/sommelier-conversations");

const H = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";
const Q = "33333333-3333-4333-8333-333333333333";
const A = "44444444-4444-4444-8444-444444444444";
const conversation = {
  id: C,
  title: "What goes with lamb?",
  titleSource: "auto",
  pinned: false,
  createdAt: "2026-12-14T10:00:00.123456+00:00",
  lastActivityAt: "2026-12-14T10:05:00.654321+00:00",
};
const answer = { source: "ai", text: "Open the Barolo.", basic: null, bottles: [], reason: null };

function dbWith(result: { data?: unknown; error?: { code?: string; message?: string } | null }) {
  const rpc = vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  const from = vi.fn(() => {
    throw new Error("the history never reads a table directly");
  });
  return { db: { rpc, from } as unknown as Db, rpc, from };
}

beforeEach(() => {
  service.rpc.mockReset();
  logError.mockReset();
});

describe("the history's repository", () => {
  it("lists a page through the database's function, and passes a cursor back exactly as it was given", async () => {
    const next = { pinned: false, activity: "2026-12-14T10:05:00.654321+00:00", id: C };
    const first = dbWith({
      data: { conversations: [conversation], next, total: 41, retentionDays: 7 },
    });
    const page = await createSommelierHistoryRepository(first.db).list(H, { limit: 30 });
    expect(first.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_list_conversations", {
      p_household_id: H,
      p_limit: 30,
    });
    expect(page).toEqual({ conversations: [conversation], next, total: 41, retentionDays: 7 });

    const second = dbWith({ data: { conversations: [], next: null, total: null } });
    const last = await createSommelierHistoryRepository(second.db).list(H, { after: next });
    // The moment keeps its microseconds: parsed to a Date and back, a row with the same millisecond could be skipped.
    expect(second.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_list_conversations", {
      p_household_id: H,
      p_after_pinned: false,
      p_after_activity: "2026-12-14T10:05:00.654321+00:00",
      p_after_id: C,
    });
    expect(last).toEqual({ conversations: [], next: null, total: null, retentionDays: null });
  });

  it("leaves out a row that is not a conversation, and never passes on a field it does not know", async () => {
    const { db } = dbWith({
      data: {
        conversations: [{ ...conversation, userId: "someone", secret: 1 }, { id: C }, "x", null],
        next: { pinned: "yes" },
        total: "41",
        retentionDays: null,
      },
    });
    const page = await createSommelierHistoryRepository(db).list(H, {});
    expect(page).toEqual({
      conversations: [conversation],
      next: null,
      total: null,
      retentionDays: null,
    });
  });

  it("opens a conversation as questions and answers in order, each with its time and rating", async () => {
    const { db, rpc } = dbWith({
      data: {
        conversation,
        nextBefore: 12,
        messages: [
          {
            seq: 14,
            question: { id: Q, text: "What goes with lamb?", createdAt: "2026-12-14T10:00:00Z" },
            answer: { id: A, answer, rating: "positive", createdAt: "2026-12-14T10:00:04Z" },
          },
          // An answer the screen cannot draw: left out together with its question.
          { seq: 16, question: { id: "q2", text: "And?" }, answer: { id: "a2", answer: {} } },
          // A rating that is not one: shown as unrated.
          {
            seq: 18,
            question: { id: "q3", text: "Cheese?" },
            answer: { id: "a3", answer, rating: "meh" },
          },
        ],
      },
    });
    const page = await createSommelierHistoryRepository(db).page(H, C, { before: 20, limit: 20 });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("sommelier_get_conversation", {
      p_household_id: H,
      p_conversation_id: C,
      p_before_seq: 20,
      p_limit: 20,
    });
    expect(page.nextBefore).toBe(12);
    expect(page.messages).toEqual([
      { id: Q, role: "user", text: "What goes with lamb?", createdAt: "2026-12-14T10:00:00Z" },
      { id: A, role: "assistant", answer, rating: "positive", createdAt: "2026-12-14T10:00:04Z" },
      { id: "q3", role: "user", text: "Cheese?" },
      { id: "a3", role: "assistant", answer, rating: null },
    ]);
  });

  it("an `interactive` part that is no longer sound is taken off a kept answer; the answer stays", async () => {
    const { db } = dbWith({
      data: {
        conversation,
        messages: [
          {
            seq: 1,
            question: { id: Q, text: "Hi" },
            answer: { id: A, answer: { ...answer, interactive: { v: 999 } } },
          },
        ],
      },
    });
    const page = await createSommelierHistoryRepository(db).page(H, C, {});
    expect(page.messages[1]).toEqual({ id: A, role: "assistant", answer, rating: null });
  });

  it("a conversation that is not the person's own is NOT_FOUND, whatever the database's reason", async () => {
    for (const message of ["not_found", "conversation_not_found"]) {
      const repo = createSommelierHistoryRepository(
        dbWith({ error: { code: "P0002", message } }).db,
      );
      await expect(repo.page(H, C, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(repo.rename(H, C, "x")).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(repo.pin(H, C, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    const outsider = createSommelierHistoryRepository(
      dbWith({ error: { code: "42501", message: "not_a_member" } }).db,
    );
    await expect(outsider.list(H, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(outsider.search(H, "lamb")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("a conversation the database did not return whole is an error, never an empty conversation", async () => {
    const repo = createSommelierHistoryRepository(dbWith({ data: { messages: [] } }).db);
    await expect(repo.page(H, C, {})).rejects.toMatchObject({ code: "INTERNAL" });
  });

  it("searches with the person's words as they are, and reads where they were found", async () => {
    const { db, rpc } = dbWith({
      data: {
        results: [
          { conversation, matchedIn: "answer", snippet: "Open the Barolo." },
          { conversation, matchedIn: "title", snippet: null },
          { conversation: { id: C }, matchedIn: "title" },
        ],
      },
    });
    const results = await createSommelierHistoryRepository(db).search(H, "100% _barolo_", 20);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("sommelier_search_conversations", {
      p_household_id: H,
      p_query: "100% _barolo_",
      p_limit: 20,
    });
    expect(results).toEqual([
      { conversation, matchedIn: "answer", snippet: "Open the Barolo." },
      { conversation, matchedIn: "title", snippet: null },
    ]);
  });

  it("finds a question already answered, or nothing", async () => {
    const found = dbWith({
      data: { conversationId: C, messageId: A, answer, conversation },
    });
    expect(await createSommelierHistoryRepository(found.db).findExchange(H, Q)).toEqual({
      conversationId: C,
      messageId: A,
      answer,
      conversation,
    });
    expect(found.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_find_exchange", {
      p_household_id: H,
      p_question_id: Q,
    });
    expect(await createSommelierHistoryRepository(dbWith({}).db).findExchange(H, Q)).toBeNull();
    const broken = dbWith({ data: { conversationId: C, messageId: A, answer: {} } });
    expect(await createSommelierHistoryRepository(broken.db).findExchange(H, Q)).toBeNull();
  });

  it("renames, pins and deletes through the functions; a delete never says whether there was anything", async () => {
    const renamed = dbWith({ data: { ...conversation, title: "Lamb", titleSource: "manual" } });
    expect(await createSommelierHistoryRepository(renamed.db).rename(H, C, "Lamb")).toMatchObject({
      title: "Lamb",
      titleSource: "manual",
    });
    expect(renamed.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_rename_conversation", {
      p_household_id: H,
      p_conversation_id: C,
      p_title: "Lamb",
    });
    const pinned = dbWith({ data: { ...conversation, pinned: true } });
    expect((await createSommelierHistoryRepository(pinned.db).pin(H, C, true)).pinned).toBe(true);
    expect(pinned.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_pin_conversation", {
      p_household_id: H,
      p_conversation_id: C,
      p_pinned: true,
    });
    const removed = dbWith({});
    await expect(createSommelierHistoryRepository(removed.db).remove(C)).resolves.toBeUndefined();
    expect(removed.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_delete_conversation", {
      p_conversation_id: C,
    });
    const all = dbWith({ data: 12 });
    expect(await createSommelierHistoryRepository(all.db).removeAll(H)).toBe(12);
    expect(all.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_delete_all_conversations", {
      p_household_id: H,
    });
  });
});

describe("keeping a question and its answer in the history (service role)", () => {
  const entry = {
    userId: "55555555-5555-4555-8555-555555555555",
    householdId: H,
    conversationId: C,
    questionId: Q,
    question: "What goes with lamb?",
    answer: answer as never,
    model: "gpt-test",
    questionKind: "pairing" as const,
  };

  it("names the conversation, or none for a new one, and returns where it was kept", async () => {
    service.rpc.mockResolvedValue({
      data: { conversationId: C, messageId: A, replayed: false, conversation },
      error: null,
    });
    expect(await recordSommelierHistoryExchange(entry)).toEqual({
      conversationId: C,
      messageId: A,
      replayed: false,
      answer: null,
      conversation,
    });
    expect(service.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_record_exchange_v2", {
      p_user_id: entry.userId,
      p_household_id: H,
      p_conversation_id: C,
      p_question_id: Q,
      p_question: entry.question,
      p_answer: answer,
      p_model: "gpt-test",
      p_question_kind: "pairing",
    });
    await recordSommelierHistoryExchange({ ...entry, conversationId: null });
    expect(service.rpc.mock.calls[1]![1]).toMatchObject({ p_conversation_id: null });
  });

  it("a conversation deleted meanwhile is not kept and not an error in the log", async () => {
    service.rpc.mockResolvedValue({
      data: null,
      error: { code: "P0002", message: "conversation_not_found" },
    });
    expect(await recordSommelierHistoryExchange(entry)).toBeNull();
    expect(logError).not.toHaveBeenCalled();
  });

  it("any other failure is logged by its code only: never a word of the question or the answer", async () => {
    service.rpc.mockResolvedValue({ data: null, error: { code: "23505", message: "duplicate" } });
    expect(await recordSommelierHistoryExchange(entry)).toBeNull();
    expect(logError).toHaveBeenCalledExactlyOnceWith(
      "sommelier_exchange_not_kept",
      expect.anything(),
      {
        code: "23505",
      },
    );
    expect(JSON.stringify(logError.mock.calls)).not.toContain("lamb");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("Barolo");
  });
});
