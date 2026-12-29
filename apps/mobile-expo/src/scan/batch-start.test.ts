import { describe, expect, it } from "vitest";
import { createBatchStart, GO_AHEAD_MS } from "./batch-start";

const KEPT = { status: "kept", startedAt: 5, photos: 2, bottles: 7 } as const;
const ELSEWHERE = { status: "household", photos: 2, bottles: 7 } as const;
const at = { userId: "user-a", answer: KEPT, where: "tabs", covered: false } as const;

describe("the question about a kept batch at the start of the app", () => {
  it("is asked once per start, also when another household becomes active", () => {
    const start = createBatchStart();
    expect(start.ask(at)).toEqual(KEPT);
    expect(start.ask(at)).toBeNull();
    // the sheet is drawn anew for the other household, where the same batch is one of another household
    expect(start.ask({ ...at, answer: ELSEWHERE })).toBeNull();
    // somebody else on this iPhone is asked about theirs
    expect(start.ask({ ...at, userId: "user-b" })).toEqual(KEPT);
    expect(createBatchStart().ask(at)).toEqual(KEPT); // the next start
  });

  it("is asked again when the batch they had open turned out to be of another household", () => {
    const start = createBatchStart();
    expect(start.ask({ ...at, where: "scanner" })).toBeNull();
    start.again("user-b");
    expect(start.ask({ ...at, answer: ELSEWHERE })).toBeNull();
    start.again("user-a");
    expect(start.ask({ ...at, answer: ELSEWHERE })).toEqual(ELSEWHERE);
    expect(start.ask({ ...at, answer: ELSEWHERE })).toBeNull();
  });

  it("waits for the answer and for the tabs", () => {
    const start = createBatchStart();
    expect(start.ask({ ...at, answer: null })).toBeNull();
    expect(start.ask({ ...at, answer: { status: "none" } })).toBeNull();
    expect(start.ask({ ...at, answer: { status: "newer" } })).toBeNull();
    expect(start.ask({ ...at, where: "elsewhere" })).toBeNull();
    expect(start.ask(at)).toEqual(KEPT);
  });

  it("is not asked after the scanner did, nor over another sheet or the keyboard, then or later", () => {
    for (const first of [
      { ...at, where: "scanner" },
      { ...at, where: "scanner", answer: null },
      { ...at, covered: true },
    ] as const) {
      const start = createBatchStart();
      expect(start.ask(first)).toBeNull();
      expect(start.ask(at)).toBeNull();
    }
  });
});

describe("what the scanner may open without asking", () => {
  it("nothing by itself: an address alone leaves the question standing", () => {
    expect(createBatchStart().mayOpen("user-a", KEPT)).toBe(false);
  });

  it("the batch they went on with, once", () => {
    const start = createBatchStart();
    start.goAhead("user-a", KEPT);
    expect(start.mayOpen("user-a", KEPT)).toBe(true);
    expect(start.mayOpen("user-a", KEPT)).toBe(false);
  });

  it("not when the scanner opens long after that tap, nor with a clock that was changed", () => {
    for (const [after, opens] of [
      [GO_AHEAD_MS, true],
      [GO_AHEAD_MS + 1, false],
      [-GO_AHEAD_MS - 1, false],
    ] as const) {
      let now = 1_000_000;
      const start = createBatchStart(() => now);
      start.goAhead("user-a", KEPT);
      now += after;
      expect([after, start.mayOpen("user-a", KEPT)]).toEqual([after, opens]);
    }
  });

  it("not another batch, nor anyone else's, and that uses it up", () => {
    for (const [userId, answer] of [
      ["user-b", KEPT],
      ["user-a", { ...KEPT, startedAt: 6 }],
      ["user-a", ELSEWHERE],
      ["user-a", { status: "none" }],
    ] as const) {
      const start = createBatchStart();
      start.goAhead("user-a", KEPT);
      expect(start.mayOpen(userId, answer)).toBe(false);
      expect(start.mayOpen("user-a", KEPT)).toBe(false);
    }
  });
});
