import type { BottleActionResult } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import type { WriteState } from "../../api/write-runner";
import { openEach, ratingTarget, refusedForGood, type Opened } from "./open-many";

type Answer = WriteState<BottleActionResult | true>;
const spot = (id: string) => ({ id, locationId: "rack", row: 1, col: Number(id.slice(1)) || 1 });
const [b1, b2, b3] = [spot("b1"), spot("b2"), spot("b3")];
const done: Answer = { status: "done", attempts: 1, result: true, repeated: false };
const refused = (code: "CONFLICT" | "NOT_FOUND"): Answer => ({
  status: "failed",
  attempts: 1,
  uncertain: false,
  error: new ApiError(code, "That bottle has already been opened.", false),
});
const lost: Answer = {
  status: "failed",
  attempts: 1,
  uncertain: true,
  error: new ApiError("NETWORK", "", true),
};

/** Answers each bottle as `answers` says (default: opened), and keeps which were sent. */
const server = (answers: Record<string, Answer[]> = {}) => {
  const sent: string[] = [];
  return {
    sent,
    open: async (b: { id: string }) => {
      sent.push(b.id);
      return answers[b.id]?.shift() ?? done;
    },
  };
};

describe("opening several bottles, one request each", () => {
  it("opens them in order and says how many are left after all of them", async () => {
    const s = server();
    const run = await openEach({ these: [b1, b2], opened: [], refused: [], left: 3, open: s.open });
    expect(s.sent).toEqual(["b1", "b2"]);
    expect(run.stopped).toBe(false);
    expect(run.opened.map((o) => [o.bottleId, o.remaining])).toEqual([
      ["b1", 3],
      ["b2", 3],
    ]);
    expect(run.opened[0]!.previous).toEqual({ locationId: "rack", row: 1, col: 1 });
  });

  it("stops at a failure that may be tried again, and a retry goes on with the same bottles only", async () => {
    const s = server({ b2: [lost] });
    const first = await openEach({
      these: [b1, b2, b3],
      opened: [],
      refused: [],
      left: 0,
      open: s.open,
    });
    expect(first.stopped).toBe(true);
    expect(first.opened.map((o) => o.bottleId)).toEqual(["b1"]);
    // still in the cellar: the two not opened yet
    expect(first.opened[0]!.remaining).toBe(2);
    const again = await openEach({
      these: [b1, b2, b3],
      opened: first.opened,
      refused: first.refused,
      left: 0,
      open: s.open,
    });
    // b1 is never sent again
    expect(s.sent).toEqual(["b1", "b2", "b2", "b3"]);
    expect(again.opened.map((o) => o.bottleId)).toEqual(["b1", "b2", "b3"]);
    expect(again.stopped).toBe(false);
  });

  it("skips a bottle that left the cellar meanwhile, says it, and goes on with the rest", async () => {
    const s = server({ b1: [refused("CONFLICT")], b2: [refused("NOT_FOUND")] });
    const run = await openEach({
      these: [b1, b2, b3],
      opened: [],
      refused: [],
      left: 1,
      open: s.open,
    });
    expect(run.stopped).toBe(false);
    expect(run.refused).toEqual(["b1", "b2"]);
    expect(run.opened.map((o) => o.bottleId)).toEqual(["b3"]);
    // a retry sends neither again
    await openEach({ these: [b1, b2, b3], ...run, left: 1, open: s.open });
    expect(s.sent).toEqual(["b1", "b2", "b3"]);
  });

  it("keeps a refusal of one bottle asked for alone on the sheet, as before", async () => {
    const s = server({ b1: [refused("CONFLICT")] });
    const run = await openEach({ these: [b1], opened: [], refused: [], left: 0, open: s.open });
    expect(run).toMatchObject({ stopped: true, opened: [], refused: [] });
  });

  it("stops when the write was dropped (the session gone), opening nothing more", async () => {
    const s = server({ b1: [{ status: "idle" }] });
    const run = await openEach({ these: [b1, b2], opened: [], refused: [], left: 0, open: s.open });
    expect(run.stopped).toBe(true);
    expect(s.sent).toEqual(["b1"]);
  });

  it("counts as refused for good only a definite CONFLICT or NOT_FOUND", () => {
    expect(refusedForGood(refused("CONFLICT"))).toBe(true);
    expect(refusedForGood(refused("NOT_FOUND"))).toBe(true);
    expect(refusedForGood(lost)).toBe(false);
    // after an attempt that may have gone through, a refusal may be the first try's own success
    expect(refusedForGood({ ...refused("CONFLICT"), uncertain: true } as Answer)).toBe(false);
    expect(
      refusedForGood({
        status: "failed",
        attempts: 1,
        uncertain: false,
        error: new ApiError("RATE_LIMITED", "", true),
      }),
    ).toBe(false);
  });
});

describe("which bottle the rating goes with", () => {
  const opened = (id: string): Opened => ({
    bottleId: id,
    previous: { locationId: null, row: null, col: null },
    remaining: 0,
    repeated: false,
  });

  it("is the first opened without a rating of the person's, so an older one is never replaced", () => {
    expect(ratingTarget([opened("b1"), opened("b2")], [])).toBe("b1");
    expect(
      ratingTarget(
        [opened("b1"), opened("b2")],
        [
          { bottleId: "b1", mine: true },
          { bottleId: "b2", mine: false },
        ],
      ),
    ).toBe("b2");
    expect(ratingTarget([opened("b1")], [{ bottleId: "b1", mine: true }])).toBeNull();
  });
});
