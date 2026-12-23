import { describe, expect, it } from "vitest";
import { AskSommelierSchema } from "./sommelier";
import {
  DeleteAllSommelierConversationsSchema,
  DeleteSommelierConversationSchema,
  isConversationSummary,
  ListSommelierConversationsSchema,
  SearchSommelierConversationsSchema,
  SommelierConversationPageSchema,
  UpdateSommelierConversationSchema,
  isStoredAnswer,
  RateSommelierAnswerSchema,
  SOMMELIER_QUESTION_KINDS,
  sommelierQuestionKind,
} from "./sommelier-conversation";

const ID = "6f1c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f";

describe("sommelierQuestionKind", () => {
  it("tells questions about the cellar itself apart, by what they want to know", () => {
    expect(sommelierQuestionKind("Where is my Musar?")).toBe("cellar_location");
    expect(sommelierQuestionKind("Hoeveel flessen heb ik?")).toBe("cellar_quantity");
    expect(sommelierQuestionKind("Which wines do I have from Italy?")).toBe("cellar_selection");
  });

  it("calls a dish a pairing, an evening an occasion, and the rest general", () => {
    expect(sommelierQuestionKind("What goes with steak?")).toBe("pairing");
    expect(sommelierQuestionKind("Friends over for dinner, what should I open?")).toBe("occasion");
    expect(sommelierQuestionKind("Tell me something about Barolo")).toBe("general");
  });

  it("only ever gives a kind the database accepts", () => {
    for (const q of ["", "?", "steak", "waar ligt de Barolo", "verjaardag", "hoi"])
      expect(SOMMELIER_QUESTION_KINDS).toContain(sommelierQuestionKind(q));
  });
});

describe("the kept conversation's contracts", () => {
  it("a question may carry the id the screen gave it, and must be a uuid", () => {
    const messages = [{ role: "user", text: "Anything?" }];
    expect(AskSommelierSchema.parse({ messages, questionId: ID }).questionId).toBe(ID);
    expect(AskSommelierSchema.parse({ messages }).questionId).toBeUndefined();
    expect(AskSommelierSchema.safeParse({ messages, questionId: "abc" }).success).toBe(false);
  });

  it("a rating is positive, negative or taken back (null), for one answer", () => {
    expect(RateSommelierAnswerSchema.parse({ messageId: ID, rating: "positive" }).rating).toBe(
      "positive",
    );
    expect(RateSommelierAnswerSchema.parse({ messageId: ID, rating: null }).rating).toBeNull();
    expect(RateSommelierAnswerSchema.safeParse({ messageId: ID, rating: "meh" }).success).toBe(
      false,
    );
    expect(RateSommelierAnswerSchema.safeParse({ messageId: ID }).success).toBe(false);
    expect(RateSommelierAnswerSchema.safeParse({ messageId: "x", rating: null }).success).toBe(
      false,
    );
  });

  it("only an answer the screen can draw is drawn again", () => {
    const answer = { source: "ai", text: "Open it.", basic: null, bottles: [], reason: null };
    expect(isStoredAnswer(answer)).toBe(true);
    expect(isStoredAnswer({ ...answer, source: "basic", text: null, basic: "soon" })).toBe(true);
    expect(isStoredAnswer({ ...answer, source: "magic" })).toBe(false);
    expect(isStoredAnswer({ ...answer, bottles: "none" })).toBe(false);
    expect(isStoredAnswer({ ...answer, text: 3 })).toBe(false);
    expect(isStoredAnswer(null)).toBe(false);
    expect(isStoredAnswer("Open it.")).toBe(false);
  });
});

describe("the history's requests (switch sommelier_conversations)", () => {
  it("a list page: a cursor as it was given, a limit within bounds", () => {
    expect(ListSommelierConversationsSchema.parse({})).toEqual({});
    expect(ListSommelierConversationsSchema.parse({ cursor: "abc", limit: "30" })).toEqual({
      cursor: "abc",
      limit: 30,
    });
    // A limit that is not one is left out (the default applies), never an error for a list.
    for (const limit of ["0", "51", "x", "1.5"])
      expect(ListSommelierConversationsSchema.parse({ limit }).limit, limit).toBeUndefined();
    expect(ListSommelierConversationsSchema.safeParse({ cursor: "a".repeat(401) }).success).toBe(
      false,
    );
    // Search text is not part of an address any more (POST .../search): a q here is dropped, never searched.
    expect(ListSommelierConversationsSchema.parse({ q: "lamb" })).toEqual({});
    // The household the screen shows, when it says one: an id.
    expect(ListSommelierConversationsSchema.parse({ householdId: ID })).toEqual({
      householdId: ID,
    });
    expect(ListSommelierConversationsSchema.safeParse({ householdId: "h1" }).success).toBe(false);
    expect(SommelierConversationPageSchema.parse({ householdId: ID })).toEqual({ householdId: ID });
    expect(SommelierConversationPageSchema.safeParse({ householdId: "h1" }).success).toBe(false);
  });

  it("a search: in the body, a text of 2 to 100 characters, a limit within bounds", () => {
    expect(SearchSommelierConversationsSchema.parse({ q: "  lamb ", householdId: ID })).toEqual({
      q: "lamb",
      householdId: ID,
    });
    expect(
      SearchSommelierConversationsSchema.parse({ q: "lamb", limit: 5, householdId: ID }),
    ).toEqual({ q: "lamb", limit: 5, householdId: ID });
    for (const body of [
      {},
      { q: " a ", householdId: ID },
      { q: "a".repeat(101), householdId: ID },
      { q: "lamb", limit: 51, householdId: ID },
      // the household the screen shows is required, and an id
      { q: "lamb" },
      { q: "lamb", householdId: "h1" },
    ])
      expect(SearchSommelierConversationsSchema.safeParse(body).success).toBe(false);
  });

  it("a page of messages: before a positive whole number, at most 100", () => {
    expect(SommelierConversationPageSchema.parse({ before: "42" })).toEqual({ before: 42 });
    expect(SommelierConversationPageSchema.parse({ before: "100" })).toEqual({ before: 100 });
    for (const before of ["0", "-1", "x", "1.5", "101", "2147483647", "99999999999"])
      expect(SommelierConversationPageSchema.safeParse({ before }).success, before).toBe(false);
  });

  it("a change: a title of 1 to 80 characters, or pinned or not: exactly one, with the household", () => {
    const shown = { householdId: ID };
    expect(UpdateSommelierConversationSchema.parse({ title: "  Lamb  ", ...shown })).toEqual({
      title: "Lamb",
      ...shown,
    });
    expect(UpdateSommelierConversationSchema.parse({ pinned: false, ...shown })).toEqual({
      pinned: false,
      ...shown,
    });
    for (const body of [
      shown,
      { title: "   ", ...shown },
      { title: "a".repeat(81), ...shown },
      { pinned: "yes", ...shown },
      { title: "Lamb", pinned: true, ...shown },
      { title: "Lamb" },
      { title: "Lamb", householdId: "h1" },
    ])
      expect(UpdateSommelierConversationSchema.safeParse(body).success, JSON.stringify(body)).toBe(
        false,
      );
  });

  it("deleting everything has to be said in words, and name the household it was confirmed in", () => {
    expect(
      DeleteAllSommelierConversationsSchema.safeParse({
        confirm: "delete-all",
        householdId: ID,
      }).success,
    ).toBe(true);
    for (const body of [
      {},
      { confirm: "delete-all" },
      { confirm: true, householdId: ID },
      { confirm: "yes", householdId: ID },
      { confirm: "delete-all", householdId: "h1" },
    ])
      expect(DeleteAllSommelierConversationsSchema.safeParse(body).success).toBe(false);
  });

  it("deleting one names the household it was confirmed in", () => {
    expect(DeleteSommelierConversationSchema.safeParse({ householdId: ID }).success).toBe(true);
    for (const body of [{}, { householdId: null }, { householdId: "h1" }])
      expect(DeleteSommelierConversationSchema.safeParse(body).success).toBe(false);
  });

  it("only a whole conversation row is a conversation", () => {
    const row = {
      id: ID,
      title: "Lamb",
      titleSource: "auto",
      pinned: false,
      createdAt: "2026-12-14T10:00:00.123456+00:00",
      lastActivityAt: "2026-12-14T10:05:00+00:00",
    };
    expect(isConversationSummary(row)).toBe(true);
    for (const broken of [
      null,
      "x",
      { ...row, title: null },
      { ...row, titleSource: "model" },
      { ...row, pinned: "no" },
      { ...row, lastActivityAt: "yesterday" },
    ])
      expect(isConversationSummary(broken)).toBe(false);
  });
});
