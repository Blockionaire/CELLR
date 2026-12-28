import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RackUnit } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { makePlace, type PlaceDraft } from "./new-place";
import type { WriteResult } from "./writes";

const unit = (id: string, label: string) => ({ id, label }) as RackUnit;
const draft: PlaceDraft = { label: "Wine fridge", kind: "fridge", rows: 6, cols: 8 };
const exists = () => new ApiError("CONFLICT", "You already have a place with that name.", false);
const lost = () => new ApiError("NETWORK", "", true);
type Answer = WriteResult<{ id: string; label: string }>;

function setup(
  answer: Answer,
  options: { units?: RackUnit[]; uncertain?: boolean; now?: RackUnit[] | null } = {},
) {
  const create = vi.fn(async () => answer);
  const reread = vi.fn(async () => (options.now === undefined ? [] : options.now));
  const run = () =>
    makePlace(draft, {
      units: options.units ?? [],
      uncertain: options.uncertain ?? false,
      reread,
      create,
    });
  return { create, reread, run };
}

// Read from the source, as the other wiring tests do: a sheet cannot run under Node.
describe("a new place halfway through adding a bottle", () => {
  const add = readFileSync(join(__dirname, "..", "add", "add-screen.tsx"), "utf8");
  it("is made in a sheet over the add, never by leaving it, and the picker turns to it", () => {
    expect(add).toContain("<NewPlaceSheet");
    expect(add).toContain("turnTo={madeId === opened.madeId ? opened.at : madeId}");
  });
  it("keeps an attempt without an answer, and its name, when the person goes a step back", () => {
    // the form is the whole add's, above its steps; the step only shows it
    const steps = add.indexOf("function Where(");
    expect(add.indexOf("useNewPlace(scope")).toBeGreaterThan(add.indexOf("function AddByHand("));
    expect(add.indexOf("useNewPlace(scope")).toBeLessThan(steps);
    expect(add.indexOf("<NewPlaceSheet form={newPlace}")).toBeGreaterThan(steps);
  });
  it("never leaves the add for it", () => {
    expect(add).not.toContain('push("/places/new")');
  });
});

describe("making a place", () => {
  it("sends it once and answers the place that was made", async () => {
    const { create, reread, run } = setup({
      status: "done",
      value: { id: "p1", label: "Wine fridge" },
    });
    expect(await run()).toEqual({ status: "made", id: "p1", label: "Wine fridge" });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(draft);
    expect(reread).not.toHaveBeenCalled();
  });

  it("sends nothing for a name that is taken", async () => {
    const { create, run } = setup({ status: "refused" }, { units: [unit("p0", "wine FRIDGE")] });
    expect(await run()).toEqual({
      status: "problem",
      problem: { kind: "nameTaken", name: "Wine fridge" },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("after a lost answer, finds the place that was made after all and sends nothing", async () => {
    const { create, run } = setup(
      { status: "refused" },
      { uncertain: true, now: [unit("p1", "Wine fridge")] },
    );
    expect(await run()).toEqual({ status: "made", id: "p1", label: "Wine fridge" });
    expect(create).not.toHaveBeenCalled();
  });

  it("after a lost answer that made nothing, sends it again", async () => {
    const { create, run } = setup(
      { status: "done", value: { id: "p2", label: "Wine fridge" } },
      { uncertain: true, now: null },
    );
    expect(await run()).toMatchObject({ status: "made", id: "p2" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("reads 'that name exists' after a lost answer as the first attempt's place", async () => {
    const reread = vi
      .fn<() => Promise<RackUnit[] | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce([unit("p1", "Wine fridge")]);
    const outcome = await makePlace(draft, {
      units: [],
      uncertain: true,
      reread,
      create: async () => ({ status: "failed", error: exists(), uncertain: false }),
    });
    expect(outcome).toEqual({ status: "made", id: "p1", label: "Wine fridge" });
  });

  it("claims nothing at a first refusal, a lost answer, or a screen that went away", async () => {
    const first = setup(
      { status: "failed", error: exists(), uncertain: false },
      { now: [unit("p9", "Wine fridge")] },
    );
    expect(await first.run()).toEqual({ status: "failed" });
    expect(first.reread).not.toHaveBeenCalled();
    expect(await setup({ status: "failed", error: lost(), uncertain: true }).run()).toEqual({
      status: "failed",
    });
    expect(await setup({ status: "dropped" }).run()).toEqual({ status: "failed" });
  });
});
