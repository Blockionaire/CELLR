import { describe, expect, it } from "vitest";
import type { SommelierAnswer } from "@cellr/domain";
import { AskSommelierSchema } from "@cellr/domain";
import {
  askableAnswer,
  chatExpired,
  chatStateFrom,
  newQuestionId,
  ratingIn,
  spoken,
  withRating,
  type Turn,
} from "./turns";

const answer = (text: string | null): SommelierAnswer => ({
  source: text === null ? "basic" : "ai",
  text,
  basic: text === null ? "soon" : null,
  bottles: [],
  reason: null,
});

describe("the kept chat on screen", () => {
  const state = chatStateFrom({
    conversation: {
      id: "c1",
      lastActivityAt: "2026-11-10T12:00:00.000Z",
      messages: [
        { id: "q1", role: "user", text: "What now?" },
        { id: "a1", role: "assistant", answer: answer("Open the Barolo."), rating: "positive" },
        { id: "q2", role: "user", text: "And then?" },
        { id: "a2", role: "assistant", answer: answer(null), rating: null },
      ],
    },
  });

  it("comes back as the same turns, with their ids and ratings", () => {
    expect(state.turns.map((t) => [t.role, "id" in t ? t.id : null])).toEqual([
      ["user", "q1"],
      ["sommelier", "a1"],
      ["user", "q2"],
      ["sommelier", "a2"],
    ]);
    expect(ratingIn(state, "a1")).toBe("positive");
    expect(ratingIn(state, "a2")).toBeNull();
    expect(chatStateFrom({ conversation: null })).toEqual({ turns: [], lastAskedAt: null });
  });

  it("is let go 7 days after its last question, also when the screen stayed open that long", () => {
    const asked = Date.parse("2026-11-10T12:00:00.000Z");
    expect(state.lastAskedAt).toBe(asked);
    const day = 86_400_000;
    expect(chatExpired(state, asked + 7 * day - 1)).toBe(false);
    expect(chatExpired(state, asked + 7 * day + 1)).toBe(true);
    // nothing kept (or not yet): nothing to let go
    expect(chatExpired({ turns: [], lastAskedAt: null }, asked + 30 * day)).toBe(false);
    expect(chatExpired(undefined, asked)).toBe(false);
    // a rating keeps when the last question was asked
    expect(withRating(state, "a1", null).lastAskedAt).toBe(asked);
  });

  it("is what the model hears next: the words, a plain answer in its own sentence", () => {
    expect(state.turns.map((t) => spoken(t, () => "These are ready."))).toEqual([
      { role: "user", text: "What now?" },
      { role: "assistant", text: "Open the Barolo." },
      { role: "user", text: "And then?" },
      { role: "assistant", text: "These are ready." },
    ]);
    expect(spoken({ role: "error", message: "x", retry: "y" }, () => "")).toBeNull();
  });

  it("sends back a long answer no longer than a turn of history may be, so the next question still goes through", () => {
    const long = "A".repeat(900);
    const sent = spoken(
      {
        role: "sommelier",
        answer: { source: "ai", text: long, basic: null, bottles: [], reason: null },
      },
      () => "",
    );
    expect(sent?.text).toHaveLength(800);
    const request = AskSommelierSchema.safeParse({
      messages: [{ role: "user", text: "And with fish?" }, sent, { role: "user", text: "Thanks" }],
    });
    expect(request.success).toBe(true);
  });

  it("a rating changes one answer only, and can be taken back", () => {
    const changed = withRating(state, "a2", "negative");
    expect(ratingIn(changed, "a2")).toBe("negative");
    expect(ratingIn(changed, "a1")).toBe("positive");
    expect(ratingIn(withRating(changed, "a1", null), "a1")).toBeNull();
    // the questions are untouched
    expect(changed.turns[0]).toBe(state.turns[0]);
  });

  it("gives every question a fresh uuid", () => {
    const ids = new Set(Array.from({ length: 50 }, newQuestionId));
    expect(ids.size).toBe(50);
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("the answer that offers 'Waarom deze wijn?'", () => {
  const bottle = {
    vintageId: "00000000-0000-4000-8000-000000000001",
    producer: "Antinori",
    wineName: "Tignanello",
    year: 2018,
  } as unknown as SommelierAnswer["bottles"][number];
  const pairing = (text: string): Turn => ({
    role: "sommelier",
    answer: { source: "ai", text, basic: null, bottles: [bottle], reason: null },
  });
  const stock: Turn = {
    role: "sommelier",
    answer: {
      source: "basic",
      text: null,
      basic: null,
      bottles: [bottle],
      reason: null,
      stock: { wine: null, candidates: [], enough: null },
    } as unknown as SommelierAnswer,
  };
  const noCards: Turn = {
    role: "sommelier",
    answer: { source: "ai", text: "Lamb likes tannin.", basic: null, bottles: [], reason: null },
  };
  const basic: Turn = {
    role: "sommelier",
    answer: { source: "basic", text: null, basic: null, bottles: [bottle], reason: null },
  };
  const question: Turn = { role: "user", text: "En nu?" };
  const error: Turn = { role: "error", message: "Mislukt", retry: "En nu?" };

  it("the newest pairing answer offers it", () => {
    const first = pairing("Tignanello.");
    expect(askableAnswer([question, first])).toBe(first);
  });

  it("an error, an unanswered question, a stock answer, a plain answer or one without cards after it keep it there", () => {
    const first = pairing("Tignanello.");
    for (const after of [
      [question],
      [question, error],
      [question, stock],
      [question, basic],
      [question, noCards],
    ])
      expect(askableAnswer([question, first, ...after])).toBe(first);
  });

  it("the same after a reload, where the failed question is gone", () => {
    const first = pairing("Tignanello.");
    const live = [question, first, question, error];
    const reloaded = live.filter((t) => t.role !== "error" && t !== live[2]);
    expect(askableAnswer(live)).toBe(first);
    expect(askableAnswer(reloaded)).toBe(first);
  });

  it("a newer pairing answer takes it; nothing before any: none", () => {
    const first = pairing("Tignanello.");
    const second = pairing("Chablis.");
    expect(askableAnswer([question, first, question, second])).toBe(second);
    expect(askableAnswer([question, stock, error])).toBeUndefined();
    expect(askableAnswer([])).toBeUndefined();
  });

  it("only while the answer and its question are still in the history the server is sent", () => {
    const first = pairing("Tignanello.");
    const later = (pairs: number) => Array.from({ length: pairs }, () => [question, stock]).flat();
    // Ten spoken turns go along, the new question included: the answer and its question fit in the eight before.
    expect(askableAnswer([question, first, ...later(3)])).toBe(first);
    expect(askableAnswer([question, first, ...later(4)])).toBeUndefined();
    // Errors are never sent, so they take no room.
    expect(askableAnswer([question, first, ...later(3), question, error])).toBe(first);
  });
});
