import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RackUnit } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { makeDesignedPlace, makePlace, type PlaceDraft } from "./new-place";
import { designConfig, designOf } from "./place-design";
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
    expect(add).toContain("turnTo={madeId}");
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

describe("making a place from a template", () => {
  const config = designConfig(designOf("cooler_dual"))!;
  const made: Answer = { status: "done", value: { id: "p1", label: "Wine fridge" } };
  const deps = (over: Partial<Parameters<typeof makeDesignedPlace>[2]> = {}) => ({
    units: [],
    uncertain: false,
    reread: vi.fn(async () => []),
    create: vi.fn(async () => made),
    pending: null,
    saveLayout: vi.fn(async (): Promise<WriteResult<unknown>> => ({ status: "done", value: {} })),
    ...over,
  });

  it("makes the place once, then saves its design for that place", async () => {
    const d = deps();
    expect(await makeDesignedPlace(draft, config, d)).toEqual({
      status: "made",
      id: "p1",
      label: "Wine fridge",
    });
    expect(d.create).toHaveBeenCalledTimes(1);
    expect(d.saveLayout).toHaveBeenCalledTimes(1);
    expect(d.saveLayout).toHaveBeenCalledWith("p1", config);
  });

  it("without a design (made plain), only makes the place", async () => {
    const d = deps();
    expect((await makeDesignedPlace(draft, null, d)).status).toBe("made");
    expect(d.saveLayout).not.toHaveBeenCalled();
  });

  it("keeps the place it made when its design is not saved, and says why", async () => {
    const d = deps({
      saveLayout: vi.fn(async () => ({
        status: "failed" as const,
        error: lost(),
        uncertain: true,
      })),
    });
    const outcome = await makeDesignedPlace(draft, config, d);
    expect(outcome).toMatchObject({ status: "partial", id: "p1", label: "Wine fridge" });
  });

  it("tries again with the design alone, for the same place: a second place is never made", async () => {
    const d = deps({ pending: { id: "p1", label: "Wine fridge" }, uncertain: true });
    expect(await makeDesignedPlace(draft, config, d)).toEqual({
      status: "made",
      id: "p1",
      label: "Wine fridge",
    });
    expect(d.create).not.toHaveBeenCalled();
    expect(d.reread).not.toHaveBeenCalled();
    expect(d.saveLayout).toHaveBeenCalledWith("p1", config);
  });

  it("gives the design to the place an earlier attempt without an answer made", async () => {
    const d = deps({ uncertain: true, reread: vi.fn(async () => [unit("p7", "Wine fridge")]) });
    expect(await makeDesignedPlace(draft, config, d)).toMatchObject({ status: "made", id: "p7" });
    expect(d.create).not.toHaveBeenCalled();
    expect(d.saveLayout).toHaveBeenCalledWith("p7", config);
  });

  it("sends no design when the place could not be made", async () => {
    const d = deps({
      create: vi.fn(async () => ({ status: "failed" as const, error: lost(), uncertain: false })),
    });
    expect(await makeDesignedPlace(draft, config, d)).toEqual({ status: "failed" });
    expect(d.saveLayout).not.toHaveBeenCalled();
  });
});

// Read from the source: the form itself cannot run under Node.
describe("the new-place form", () => {
  const form = readFileSync(join(__dirname, "new-place-form.tsx"), "utf8");
  it("sends both writes through the screen's one write, so an answer for another household is dropped", () => {
    expect(form).toContain("create: (place) => write.run(() => createPlace(scope.api, place))");
    expect(form).toContain(
      "saveLayout: (id, layout) => write.run(() => saveLayout(scope.api, id, layout))",
    );
    expect(form).toContain("if (!write.current()) return;");
  });
  it("sends a design only where the server saves designs, and says before saving when it does not", () => {
    expect(form).toContain("const config = writes ? designConfig(design) : null;");
    expect(form).toContain('t("mobile.places.new.closed"');
    expect(form).toContain("(checking && isDesigned(design.type))");
  });
});
