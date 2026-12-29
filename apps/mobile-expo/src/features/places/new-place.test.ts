import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RackUnit } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { designStateIn, makeDesignedPlace, makePlace, type PlaceDraft } from "./new-place";
import { designConfig, designOf } from "./place-design";
import type { WriteResult } from "./writes";

/** A place as the list has it: by default an empty wine fridge of the draft's 6 shelves of 8 spots. */
const unit = (id: string, label: string, over: Partial<RackUnit> = {}) =>
  ({ id, label, kind: "fridge", rows: 6, cols: 8, used: 0, bottles: [], ...over }) as RackUnit;
const draft: PlaceDraft = { label: "Wine fridge", kind: "fridge", rows: 6, cols: 8 };
const exists = () => new ApiError("CONFLICT", "You already have a place with that name.", false);
const lost = () => new ApiError("NETWORK", "", true);
type Answer = WriteResult<{ id: string; label: string }>;

function setup(
  answer: Answer,
  options: {
    units?: RackUnit[];
    uncertain?: boolean;
    now?: RackUnit[] | null;
    before?: string[];
  } = {},
) {
  const create = vi.fn(async () => answer);
  const reread = vi.fn(async () => (options.now === undefined ? [] : options.now));
  const run = () =>
    makePlace(draft, {
      units: options.units ?? [],
      uncertain: options.uncertain ?? false,
      reread,
      create,
      before: new Set(options.before ?? []),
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
  it("is the same in the scanner, where a page over it would be a second sheet that ends on the new place", () => {
    const scan = readFileSync(join(__dirname, "..", "add", "scanner-screen.tsx"), "utf8");
    expect(scan).not.toContain('push("/places/new")');
    const step = scan.indexOf("function SpotChoice(");
    // the form is the whole scan's; the step only shows it
    expect(scan.indexOf("useNewPlace(")).toBeLessThan(step);
    expect(scan.indexOf("<NewPlaceSheet form={newPlace}")).toBeGreaterThan(step);
    expect(scan).toContain("turnTo={madeId}");
  });
  it("is offered under the picker by hand and after a scan, also when there are places or they are full", () => {
    const screens = { "add-screen.tsx": "add.busy", "scanner-screen.tsx": "!placeOpen(draft)" };
    for (const [file, disabled] of Object.entries(screens)) {
      const source = readFileSync(join(__dirname, "..", "add", file), "utf8").replace(/\s+/g, " ");
      const under = source.slice(source.indexOf("<PlacePicker"));
      const picker = under.slice(under.indexOf("units={units} />") + "units={units} />".length);
      // the only condition is that the places are known: not how many there are, nor how full
      expect(picker, file).toMatch(/^ \{racks\.data !== undefined \? \( <Button needsConnection /);
      const button = picker.slice(0, picker.indexOf("/> ) : null}"));
      expect(button, file).toContain(`disabled={${disabled}}`);
      expect(button, file).toContain('label={t("racks.newPlace")} onPress={() => setMaking(true)}');
      // and it is the one way there: nothing offers it only when there is no place
      expect(source.split("setMaking(true)"), file).toHaveLength(2);
    }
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
    expect(await run()).toEqual({ status: "made", id: "p1", label: "Wine fridge", found: true });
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
      before: new Set(),
    });
    expect(outcome).toEqual({ status: "made", id: "p1", label: "Wine fridge", found: true });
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
    before: new Set<string>(),
    pending: null,
    saveLayout: vi.fn(async (): Promise<WriteResult<unknown>> => ({ status: "done", value: {} })),
    designState: vi.fn(async () => "none" as const),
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

  // The review's two scenarios: a retry after an attempt without an answer must never give the design to a place that
  // was already there, nor to one that cannot be the attempt's.
  describe("a retry after an attempt without an answer", () => {
    const taken = { status: "problem", problem: { kind: "nameTaken", name: "Wine fridge" } };

    it("never gives the design to a place that was there before the first attempt", async () => {
      // "Wine fridge" was there (p0); the person typed that name, the attempt had no answer (the server refused it,
      // as the name was taken, but the answer was lost), and they try again
      const d = deps({
        uncertain: true,
        before: new Set(["p0"]),
        reread: vi.fn(async () => [unit("p0", "Wine fridge")]),
      });
      expect(await makeDesignedPlace(draft, config, d)).toEqual(taken);
      expect(d.create).not.toHaveBeenCalled();
      expect(d.saveLayout).not.toHaveBeenCalled();
    });

    it("nor when the server answers 'that name exists' for a place that was there", async () => {
      const d = deps({
        uncertain: true,
        before: new Set(["p0"]),
        reread: vi
          .fn<() => Promise<RackUnit[] | null>>()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce([unit("p0", "Wine fridge")]),
        create: vi.fn(async () => ({
          status: "failed" as const,
          error: exists(),
          uncertain: false,
        })),
      });
      expect(await makeDesignedPlace(draft, config, d)).toEqual(taken);
      expect(d.saveLayout).not.toHaveBeenCalled();
    });

    it("nor to a new place of that name that cannot be the attempt's: another kind or size, or bottles in it", async () => {
      for (const other of [
        unit("p8", "Wine fridge", { kind: "rack" }),
        unit("p8", "Wine fridge", { rows: 5 }),
        unit("p8", "Wine fridge", { cols: 4 }),
        unit("p8", "Wine fridge", { used: 2 }),
        unit("p8", "Wine fridge", { bottles: [{}] as RackUnit["bottles"] }),
      ]) {
        const d = deps({
          uncertain: true,
          before: new Set(["p0"]),
          reread: vi.fn(async () => [other]),
        });
        expect(await makeDesignedPlace(draft, config, d)).toEqual(taken);
        expect(d.create).not.toHaveBeenCalled();
        expect(d.saveLayout).not.toHaveBeenCalled();
      }
    });

    it("leaves a found place that has a design already, and says so: nothing is sent to it", async () => {
      const d = deps({
        uncertain: true,
        before: new Set(["p0"]),
        reread: vi.fn(async () => [unit("p7", "Wine fridge")]),
        designState: vi.fn(async () => "designed" as const),
      });
      expect(await makeDesignedPlace(draft, config, d)).toEqual({
        status: "designedAlready",
        label: "Wine fridge",
      });
      expect(d.designState).toHaveBeenCalledWith("p7");
      expect(d.saveLayout).not.toHaveBeenCalled();
    });

    it("asks only of a place read back, never of the one this attempt made or one waiting for its design", async () => {
      const made = deps();
      await makeDesignedPlace(draft, config, made);
      expect(made.designState).not.toHaveBeenCalled();
      const waiting = deps({ pending: { id: "p1", label: "Wine fridge" }, uncertain: true });
      await makeDesignedPlace(draft, config, waiting);
      expect(waiting.designState).not.toHaveBeenCalled();
    });

    it("where the design cannot be read, madeByUs's checks stand alone", async () => {
      const d = deps({
        uncertain: true,
        reread: vi.fn(async () => [unit("p7", "Wine fridge")]),
        designState: vi.fn(async () => "unknown" as const),
      });
      expect(await makeDesignedPlace(draft, config, d)).toMatchObject({ status: "made", id: "p7" });
      expect(d.saveLayout).toHaveBeenCalledWith("p7", config);
    });

    it("gives it to the new, empty place of the draft's kind that the attempt made", async () => {
      const d = deps({
        uncertain: true,
        before: new Set(["p0"]),
        reread: vi.fn(async () => [unit("p0", "Cellar"), unit("p7", "Wine fridge")]),
      });
      expect(await makeDesignedPlace(draft, config, d)).toMatchObject({ status: "made", id: "p7" });
      expect(d.saveLayout).toHaveBeenCalledWith("p7", config);
    });
  });

  it("reads a place's design from the Smart Cellar's list", () => {
    const list = [
      { id: "p1", templateId: null },
      { id: "p2", templateId: "cooler_dual" },
    ];
    expect(designStateIn(list, "p1")).toBe("none");
    expect(designStateIn(list, "p2")).toBe("designed");
    expect(designStateIn(list, "p3")).toBe("unknown");
    expect(designStateIn(null, "p1")).toBe("unknown");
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
    expect(form).toMatch(
      /create: \(place\) =>\s+write\.run\(\(\) => createPlace\(scope\.api, place\), \{ refresh: config === null \}\)/,
    );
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
  it("says when it could not be checked, with a way to check again", () => {
    expect(form).toContain("const unchecked = capabilities.data === undefined && !checking;");
    expect(form).toContain('t("mobile.places.new.unchecked"');
    expect(form).toContain("onPress: form.checkAgain");
  });
  it("reads the places again once, after the design, not between the two writes", () => {
    expect(form).toContain("{ refresh: config === null }");
    expect(form).toContain("void write.refresh(); // the place is there all the same");
  });
  it("keeps the ids from before the first attempt, and locks what was sent until its outcome is known", () => {
    expect(form).toContain("if (!pending && !write.uncertain) {");
    // read fresh at the first press, never from what the screen had
    expect(form).toMatch(
      /if \(!pending && !write\.uncertain\) \{[\s\S]*?const read = await racks\.refetch\(\);\s+known = read\.isError \? undefined : read\.data\?\.units;/,
    );
    expect(form).toContain("before.current = new Set(known.map((unit) => unit.id));");
    expect(form).toContain("before: before.current,");
    expect(form).toContain("locked: busy || write.uncertain || pending !== null,");
  });
  it("puts no name in its notices, so typing does not have them read out again", () => {
    for (const key of ["closed", "unchecked", "twoSteps", "checking"])
      expect(form).not.toMatch(new RegExp(`mobile\\.places\\.new\\.${key}", \\{[^}]*name`));
  });
});

describe("the new-place screen and sheet", () => {
  const form = readFileSync(join(__dirname, "new-place-form.tsx"), "utf8");
  const screen = readFileSync(join(__dirname, "new-screen.tsx"), "utf8");
  const sheet = readFileSync(join(__dirname, "new-place-sheet.tsx"), "utf8");
  const ui = readFileSync(join(__dirname, "..", "..", "ui", "sheet.tsx"), "utf8");
  it("keep the preview in sight at the top, except while the keyboard is up or VoiceOver is on", () => {
    expect(screen).toContain("stickyHeaderIndices={typing || reader ? undefined : [0]}");
    expect(screen.indexOf("<NewPlacePreview")).toBeLessThan(screen.indexOf("<NewPlaceFields"));
    expect(sheet).toContain('pinned={<NewPlacePreview form={form} where="sheet" />}');
    expect(ui).toContain("pinned && !typing && !reader ?");
  });
  it("draw the pinned preview on an opaque band of the full width, in the page's own colour", () => {
    expect(form).toMatch(
      /band: \{\s+backgroundColor: colors\.canvas,\s+marginHorizontal: -spacing\.gutter,/,
    );
    expect(form).toContain("<View style={[styles.band, light]}>{preview}</View>");
    expect(form).toContain('const light = usePageLight("bar");');
    expect(ui).toMatch(
      /pinned: \{\s+backgroundColor: colors\.canvas,\s+marginHorizontal: -spacing\.gutter,/,
    );
    // clear of what is above and below it
    expect(form).toMatch(/band: \{[^}]*paddingVertical: space\.sm,/);
    expect(ui).toMatch(/pinned: \{[^}]*paddingVertical: space\.sm,/);
  });
  it("only a sheet that pins something listens to the keyboard and VoiceOver", () => {
    expect(ui).toContain("useKeyboardShown(pinned !== undefined)");
    expect(ui).toContain("useScreenReader(pinned !== undefined)");
  });
  it("hold the page while the place and its design are being saved", () => {
    expect(screen).toContain("usePreventRemove(form.busy");
    expect(screen).toContain("gestureEnabled: !form.busy, headerBackVisible: !form.busy");
    expect(screen).toContain("if (made && !busy)");
    expect(sheet).toContain("locked={form.busy}");
  });
});
