import type { PlacedBottle } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { SessionEndedError, SignedOutError } from "../../auth/tokens";
import { deferred } from "../../test/fakes";
import {
  alreadyDeleted,
  createWriteRunner,
  createdAfterAll,
  mayHaveHappened,
  moveFailure,
  placeIsStale,
  shownAsBottles,
  spotTakenMeanwhile,
} from "./writes";

const offline = () => new ApiError("NETWORK", "", true);
const taken = () => new ApiError("CONFLICT", "That spot was just taken. Pick another.", false);

function runner(current = () => true) {
  const refresh = vi.fn(async () => undefined);
  return { refresh, run: createWriteRunner({ refresh, current }) };
}

describe("a place write", () => {
  it("is sent once per tap: a second tap while it is on its way sends nothing", async () => {
    const { run } = runner();
    const answer = deferred<string>();
    const write = vi.fn(() => answer.promise);
    const first = run.run(write);
    expect(run.busy()).toBe(true);
    expect(await run.run(write)).toEqual({ status: "refused" });
    answer.resolve("ok");
    expect(await first).toEqual({ status: "done", value: "ok" });
    expect(write).toHaveBeenCalledTimes(1);
    expect(run.busy()).toBe(false);
  });

  it("refreshes the places and the cellar once after it went through, and not after a failure", async () => {
    const { run, refresh } = runner();
    await run.run(async () => "ok");
    expect(refresh).toHaveBeenCalledTimes(1);
    await run.run(async () => Promise.reject(taken()));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("is never resent by itself: a failure is handed back, and says whether it may have happened", async () => {
    const { run } = runner();
    const write = vi.fn(async () => Promise.reject(offline()));
    expect(await run.run(write)).toEqual({ status: "failed", error: offline(), uncertain: true });
    expect(write).toHaveBeenCalledTimes(1);
    expect(await run.run(async () => Promise.reject(taken()))).toMatchObject({
      status: "failed",
      uncertain: false,
    });
  });

  it("counts a write that went through, even when the refresh after it fails", async () => {
    const run = createWriteRunner({
      refresh: async () => Promise.reject(offline()),
      current: () => true,
    });
    expect(await run.run(async () => 1)).toEqual({ status: "done", value: 1 });
  });

  it("shows nothing when the session ended or changed hands while it was on its way", async () => {
    const { run, refresh } = runner();
    expect(await run.run(async () => Promise.reject(new SignedOutError()))).toEqual({
      status: "dropped",
    });
    expect(await run.run(async () => Promise.reject(new SessionEndedError()))).toEqual({
      status: "dropped",
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows nothing when its screen went away meanwhile (another household, a sign-out)", async () => {
    let onScreen = true;
    const { run } = runner(() => onScreen);
    const answer = deferred<string>();
    const done = run.run(() => answer.promise);
    onScreen = false;
    answer.resolve("ok");
    expect(await done).toEqual({ status: "dropped" });
    const failing = deferred<string>();
    onScreen = true;
    const failed = run.run(() => failing.promise);
    onScreen = false;
    failing.reject(taken());
    expect(await failed).toEqual({ status: "dropped" });
  });
});

describe("what a failure means", () => {
  it("may have happened only without an answer or after a server error", () => {
    expect(mayHaveHappened(offline())).toBe(true);
    expect(mayHaveHappened(new ApiError("INTERNAL", "", true))).toBe(true);
    for (const code of [
      "CONFLICT",
      "FORBIDDEN",
      "NOT_FOUND",
      "VALIDATION",
      "RATE_LIMITED",
    ] as const)
      expect(mayHaveHappened(new ApiError(code, "", false))).toBe(false);
    expect(mayHaveHappened(new Error("bug"))).toBe(false);
  });

  it("a move: a spot taken meanwhile or a bottle gone reloads the map; no answer is uncertain", () => {
    expect(moveFailure(taken())).toBe("reload");
    expect(spotTakenMeanwhile(taken())).toBe(true);
    expect(
      moveFailure(new ApiError("CONFLICT", "That bottle is no longer in the cellar.", false)),
    ).toBe("reload");
    expect(
      spotTakenMeanwhile(
        new ApiError("CONFLICT", "That bottle is no longer in the cellar.", false),
      ),
    ).toBe(false);
    expect(moveFailure(new ApiError("NOT_FOUND", "We couldn't find that place.", false))).toBe(
      "reload",
    );
    expect(moveFailure(offline())).toBe("uncertain");
    expect(
      moveFailure(new ApiError("VALIDATION", "That spot doesn't exist in this place.", false)),
    ).toBe("refused");
  });

  it("a create refused as a name that exists, after an uncertain attempt, made the place the first time", () => {
    const exists = new ApiError("CONFLICT", "You already have a place with that name.", false);
    expect(createdAfterAll(exists, true)).toBe(true);
    expect(createdAfterAll(exists, false)).toBe(false); // a name someone else had already
    expect(createdAfterAll(offline(), true)).toBe(false);
  });

  it("a delete answered not found is done: the place is gone", () => {
    expect(alreadyDeleted(new ApiError("NOT_FOUND", "We couldn't find that place.", false))).toBe(
      true,
    );
    expect(
      alreadyDeleted(
        new ApiError("FORBIDDEN", "Only the household's owner can delete a place.", false),
      ),
    ).toBe(false);
  });
});

describe("a place's change that was refused", () => {
  it("shows the places as they are now when the phone's picture was old, and not after a lost answer", () => {
    const part = "There are still bottles in the part you're removing. Move them first.";
    expect(placeIsStale(new ApiError("CONFLICT", part, false))).toBe(true);
    expect(placeIsStale(new ApiError("NOT_FOUND", "We couldn't find that place.", false))).toBe(
      true,
    );
    expect(placeIsStale(offline())).toBe(false);
    expect(placeIsStale(new ApiError("VALIDATION", "", false))).toBe(false);
  });

  it("gives way to the bottles it is about once those are fetched, and to nothing else", () => {
    const part = new ApiError(
      "CONFLICT",
      "There are still bottles in the part you're removing. Move them first.",
      false,
    );
    const name = new ApiError("CONFLICT", "You already have a place with that name.", false);
    const place = (row: number) => ({
      rows: 3,
      cols: 4,
      bottles: [{ row, col: 1 } as PlacedBottle],
    });
    expect(shownAsBottles(part, { rows: 2 }, place(3))).toBe(true);
    expect(shownAsBottles(part, { rows: 2 }, place(2))).toBe(false); // moved again meanwhile: the reason stays
    expect(shownAsBottles(part, { rows: 2 }, undefined)).toBe(false);
    expect(shownAsBottles(name, { rows: 2 }, place(3))).toBe(false);
  });
});
