import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE HISTORY'S REPOSITORY (migration 0084). Every read and change is one of the database's own functions, run by the
 * service role as the person of this request (its `*_as_user` call: no session may call the history itself); the
 * repository adds nothing to who may see what. What these tests hold: the right function with the right arguments
 * and this request's person as `p_actor`, nothing else (no table is read directly, no second call), and that what
 * comes back is checked before it is shown. The one read of a table: the person's own membership row, right before the
 * sommelier is asked.
 */

const service = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
const keyed = vi.hoisted(() => ({ on: true }));
vi.mock("@/server/privileged/client", () => ({
  createServiceClient: () => (keyed.on ? service : null),
}));
const logError = vi.hoisted(() => vi.fn());
vi.mock("@/server/log", () => ({ logError, logInfo: vi.fn(), logWarn: vi.fn() }));
const { recordSommelierHistoryExchange } =
  await import("@/server/privileged/sommelier-conversations");
const { createSommelierHistoryRepository } = await import("./sommelier-history");

/** This request's verified person. */
const U = "66666666-6666-4666-8666-666666666666";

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

/** The service role's next answer. `db` is the person the repository is made for. */
function dbWith(result: { data?: unknown; error?: { code?: string; message?: string } | null }) {
  service.rpc.mockReset();
  service.rpc.mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  return { db: U, rpc: service.rpc };
}

beforeEach(() => {
  service.rpc.mockReset();
  service.from.mockReset();
  service.from.mockImplementation(() => {
    throw new Error("the history never reads a table directly");
  });
  keyed.on = true;
  logError.mockReset();
});

describe("the history's repository", () => {
  it("lists a page through the database's function, and passes a cursor back exactly as it was given", async () => {
    const next = { pinned: false, activity: "2026-12-14T10:05:00.654321+00:00", id: C };
    const first = dbWith({
      data: { conversations: [conversation], next, total: 41, retentionDays: 7 },
    });
    const page = await createSommelierHistoryRepository(first.db).list(H, { limit: 30 });
    expect(first.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_list_conversations_as_user", {
      p_household_id: H,
      p_limit: 30,
      p_actor: U,
    });
    expect(page).toEqual({ conversations: [conversation], next, total: 41, retentionDays: 7 });

    const second = dbWith({ data: { conversations: [], next: null, total: null } });
    const last = await createSommelierHistoryRepository(second.db).list(H, { after: next });
    // The moment keeps its microseconds: parsed to a Date and back, a row with the same millisecond could be skipped.
    expect(second.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_list_conversations_as_user", {
      p_household_id: H,
      p_after_pinned: false,
      p_after_activity: "2026-12-14T10:05:00.654321+00:00",
      p_after_id: C,
      p_actor: U,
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
    expect(rpc).toHaveBeenCalledExactlyOnceWith("sommelier_get_conversation_as_user", {
      p_household_id: H,
      p_conversation_id: C,
      p_skip: 20,
      p_limit: 20,
      p_actor: U,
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
      dbWith({ error: { code: "P0002", message } });
      const repo = createSommelierHistoryRepository(U);
      await expect(repo.page(H, C, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(repo.rename(H, C, "x")).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(repo.pin(H, C, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    dbWith({ error: { code: "42501", message: "not_a_member" } });
    const outsider = createSommelierHistoryRepository(U);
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
    expect(rpc).toHaveBeenCalledExactlyOnceWith("sommelier_search_conversations_as_user", {
      p_household_id: H,
      p_query: "100% _barolo_",
      p_limit: 20,
      p_actor: U,
    });
    expect(results).toEqual([
      { conversation, matchedIn: "answer", snippet: "Open the Barolo." },
      { conversation, matchedIn: "title", snippet: null },
    ]);
  });

  it("before the sommelier is asked: the kept answer, busy, or a reservation; anything else is no answer", async () => {
    const kept = dbWith({
      data: { state: "replay", conversationId: C, messageId: A, answer, conversation },
    });
    expect(await createSommelierHistoryRepository(kept.db).begin(H, C, Q)).toEqual({
      state: "replay",
      conversationId: C,
      messageId: A,
      answer,
      conversation,
    });
    expect(kept.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_begin_exchange_as_user", {
      p_household_id: H,
      p_conversation_id: C,
      p_client_key: Q,
      p_actor: U,
    });
    const fresh = dbWith({ data: { state: "reserved", token: "t-1" } });
    expect(await createSommelierHistoryRepository(fresh.db).begin(H, null, Q)).toEqual({
      state: "reserved",
      token: "t-1",
    });
    expect(fresh.rpc.mock.calls[0]![1]).toMatchObject({ p_conversation_id: null });
    expect(
      await createSommelierHistoryRepository(
        dbWith({ data: { state: "busy", ticket: "w-1" } }).db,
      ).begin(H, C, Q),
    ).toEqual({ state: "busy", ticket: "w-1" });
    for (const data of [
      null,
      {},
      { state: "busy" },
      { state: "replay", conversationId: C, messageId: A, answer: {} },
    ])
      await expect(
        createSommelierHistoryRepository(dbWith({ data }).db).begin(H, C, Q),
      ).rejects.toMatchObject({ code: "INTERNAL" });
  });

  it("a key used for another conversation is CONFLICT; a conversation not the person's own NOT_FOUND", async () => {
    const used = dbWith({ error: { code: "23505", message: "key_conflict" } });
    await expect(createSommelierHistoryRepository(used.db).begin(H, C, Q)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const gone = dbWith({ error: { code: "P0002", message: "not_found" } });
    await expect(createSommelierHistoryRepository(gone.db).begin(H, C, Q)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("a waiting request only looks, by the ticket: replay, busy or gone; anything else is not trusted", async () => {
    const kept = dbWith({
      data: { state: "replay", conversationId: C, messageId: A, answer, conversation },
    });
    expect(await createSommelierHistoryRepository(kept.db).watch(H, null, Q, "w-1")).toEqual({
      state: "replay",
      conversationId: C,
      messageId: A,
      answer,
      conversation,
    });
    expect(kept.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_await_exchange_as_user", {
      p_household_id: H,
      p_conversation_id: null,
      p_client_key: Q,
      p_ticket: "w-1",
      p_actor: U,
    });
    for (const state of ["busy", "gone"] as const)
      expect(
        await createSommelierHistoryRepository(dbWith({ data: { state } }).db).watch(
          H,
          C,
          Q,
          "w-1",
        ),
      ).toEqual({ state });
    for (const data of [null, {}, { state: "reserved", token: "t-1" }])
      await expect(
        createSommelierHistoryRepository(dbWith({ data }).db).watch(H, C, Q, "w-1"),
      ).rejects.toMatchObject({ code: "INTERNAL" });
    const conflict = dbWith({ error: { code: "23505", message: "key_conflict" } });
    await expect(
      createSommelierHistoryRepository(conflict.db).watch(H, C, Q, "w-1"),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("gives a reservation back by its key and token", async () => {
    const released = dbWith({});
    await createSommelierHistoryRepository(released.db).release(Q, "t-1");
    expect(released.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_release_exchange_as_user", {
      p_client_key: Q,
      p_token: "t-1",
      p_actor: U,
    });
  });

  // Third review of #271, H3: read fresh right before the sommelier is asked; the row of this request's person only.
  it("reads whether this request's person is still a member: their own row in that household, nothing else", async () => {
    for (const [row, member] of [
      [{ user_id: U }, true],
      [null, false],
    ] as const) {
      const eq = vi.fn();
      const query = {
        select: vi.fn(() => query),
        eq: eq.mockImplementation(() => query),
        maybeSingle: vi.fn(async () => ({ data: row, error: null })),
      };
      service.from.mockReset().mockReturnValue(query);
      expect(await createSommelierHistoryRepository(U).member(H)).toBe(member);
      expect(service.from).toHaveBeenCalledExactlyOnceWith("household_members");
      expect(eq.mock.calls).toEqual([
        ["household_id", H],
        ["user_id", U],
      ]);
    }
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it("more than 50 pinned is a validation error that says why", async () => {
    const full = dbWith({ error: { code: "22023", message: "too_many_pinned" } });
    await expect(createSommelierHistoryRepository(full.db).pin(H, C, true)).rejects.toMatchObject({
      code: "VALIDATION",
      message: expect.stringContaining("50"),
    });
  });

  it("the person is always this request's: an argument can never name someone else", async () => {
    const { rpc } = dbWith({ data: { conversations: [], next: null, total: 0 } });
    const repo = createSommelierHistoryRepository(U);
    // (a cast stands for a caller that tries anyway)
    await repo.list(H, { p_actor: "someone-else" } as never);
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_actor: U });
    expect(Object.keys(rpc.mock.calls[0]![1] as object).at(-1)).toBe("p_actor");
  });

  it("without the service key nothing is read, and the request fails (never a session's call instead)", async () => {
    keyed.on = false;
    const repo = createSommelierHistoryRepository(U);
    await expect(repo.list(H, {})).rejects.toMatchObject({ code: "INTERNAL" });
    await expect(repo.removeAll(H)).rejects.toMatchObject({ code: "INTERNAL" });
    expect(service.rpc).not.toHaveBeenCalled();
  });

  it("renames, pins and deletes through the functions; a delete never says whether there was anything", async () => {
    const renamed = dbWith({ data: { ...conversation, title: "Lamb", titleSource: "manual" } });
    expect(await createSommelierHistoryRepository(renamed.db).rename(H, C, "Lamb")).toMatchObject({
      title: "Lamb",
      titleSource: "manual",
    });
    expect(renamed.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_rename_conversation_as_user", {
      p_household_id: H,
      p_conversation_id: C,
      p_title: "Lamb",
      p_actor: U,
    });
    const pinned = dbWith({ data: { ...conversation, pinned: true } });
    expect((await createSommelierHistoryRepository(pinned.db).pin(H, C, true)).pinned).toBe(true);
    expect(pinned.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_pin_conversation_as_user", {
      p_household_id: H,
      p_conversation_id: C,
      p_pinned: true,
      p_actor: U,
    });
    const removed = dbWith({});
    await expect(
      createSommelierHistoryRepository(removed.db).remove(H, C),
    ).resolves.toBeUndefined();
    expect(removed.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_delete_conversation_as_user", {
      p_household_id: H,
      p_conversation_id: C,
      p_actor: U,
    });
    const all = dbWith({ data: 12 });
    expect(await createSommelierHistoryRepository(all.db).removeAll(H)).toBe(12);
    expect(all.rpc).toHaveBeenCalledExactlyOnceWith("sommelier_delete_all_conversations_as_user", {
      p_household_id: H,
      p_actor: U,
    });
  });
});

describe("keeping a question and its answer in the history (service role)", () => {
  const entry = {
    userId: "55555555-5555-4555-8555-555555555555",
    householdId: H,
    conversationId: C,
    questionId: Q,
    reservation: "t-1",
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
      p_reservation: "t-1",
      p_question: entry.question,
      p_answer: answer,
      p_model: "gpt-test",
      p_question_kind: "pairing",
    });
    await recordSommelierHistoryExchange({ ...entry, conversationId: null });
    expect(service.rpc.mock.calls[1]![1]).toMatchObject({ p_conversation_id: null });
  });

  it("a conversation deleted meanwhile, or a reservation gone, is not kept and not an error in the log", async () => {
    for (const message of ["conversation_not_found", "reservation_gone"]) {
      service.rpc.mockResolvedValue({ data: null, error: { code: "P0002", message } });
      expect(await recordSommelierHistoryExchange(entry)).toBeNull();
    }
    expect(logError).not.toHaveBeenCalled();
  });

  it("refused because the person is no longer a member: told apart from a failure, and not logged as one", async () => {
    service.rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "not_a_member" },
    });
    expect(await recordSommelierHistoryExchange(entry)).toBe("not_a_member");
    expect(logError).not.toHaveBeenCalled();
    // Another refusal by the same code is a failure to keep (null), as before.
    service.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "forbidden" } });
    expect(await recordSommelierHistoryExchange(entry)).toBeNull();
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
