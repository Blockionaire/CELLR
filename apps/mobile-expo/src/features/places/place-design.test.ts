import {
  checkZones,
  defaultStorageConfig,
  FRIDGE_MODELS,
  fridgeModel,
  STORAGE_TEMPLATES,
  StorageConfigSchema,
  type SmartCellarCapabilities,
} from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  DESIGNED,
  designConfig,
  designOf,
  designOfFridge,
  designWrites,
  differsFromFridge,
  dimensionRange,
  kindOf,
  maxZones,
  firstStep,
  narrowerRows,
  nextStep,
  pickFridge,
  pickType,
  undoStep,
  PLACE_TYPES,
  PLAIN_KINDS,
  previewCooler,
  setDimension,
  setZoneCount,
  setZonePurpose,
  setZoneSplit,
  setZoneTemp,
  startTemp,
} from "./place-design";
import { MAX_POSITIONS, MAX_SHELVES, templateFor } from "./model";
import { TONES } from "./templates";

const caps = (over: Partial<SmartCellarCapabilities> = {}): SmartCellarCapabilities => ({
  version: 1,
  reads: true,
  writes: true,
  depthPlacement: false,
  schema: { reads: "ready", writes: "ready" },
  catalogVersion: 1,
  appearanceVersion: 1,
  exportVersions: [1],
  ...over,
});

describe("the types a new place can be", () => {
  it("are the website's classic rack and its three coolers, then the other kinds made plain", () => {
    expect(PLACE_TYPES).toEqual([
      "rack_classic",
      "cooler_single",
      "cooler_dual",
      "cooler_undercounter",
      "cabinet",
      "shelving",
      "wall",
      "other",
    ]);
    expect(kindOf("cooler_dual")).toBe("fridge");
    expect(kindOf("rack_classic")).toBe("rack");
    expect(kindOf("wall")).toBe("wall");
  });

  it("start exactly as the website's templates come out of the box", () => {
    for (const type of DESIGNED) {
      const { structure } = defaultStorageConfig(type);
      expect(designOf(type)).toEqual({
        type,
        rows: structure.rows,
        cols: structure.cols,
        zones: structure.zones,
      });
    }
    // a dual-zone cooler: serving on top at 8 °C, keeping below at 12 °C, half the shelves each
    expect(designOf("cooler_dual").zones).toEqual([
      { fromRow: 1, toRow: 4, purpose: "serving", targetTempC: 8 },
      { fromRow: 5, toRow: 8, purpose: "storage", targetTempC: 12 },
    ]);
    for (const kind of PLAIN_KINDS) expect(designOf(kind)).toMatchObject(templateFor(kind));
  });

  it("are saved with the template's structure and default look, as the domain's schema accepts it", () => {
    for (const type of DESIGNED) {
      const config = designConfig(designOf(type))!;
      expect(StorageConfigSchema.safeParse(config).success).toBe(true);
      expect(config.appearance).toEqual(defaultStorageConfig(type).appearance);
      expect(config.structure.cellCapacity).toBe(1);
    }
    for (const kind of PLAIN_KINDS) expect(designConfig(designOf(kind))).toBeNull();
  });
});

describe("shelves and positions", () => {
  it("stay within the template's limits and its most bottles", () => {
    const dual = designOf("cooler_dual");
    const t = STORAGE_TEMPLATES.cooler_dual;
    expect(dimensionRange(dual, "rows").min).toBe(t.rows.min);
    expect(setDimension(dual, "rows", 99).design.rows).toBe(t.rows.max);
    expect(setDimension(dual, "rows", 0).design.rows).toBe(t.rows.min);
    // as many shelves and positions as allowed: never more bottles than the template holds
    const wide = setDimension(setDimension(dual, "rows", 20).design, "cols", 99).design;
    expect(wide.rows * wide.cols).toBeLessThanOrEqual(t.maxCapacity);
    expect(dimensionRange(designOf("cabinet"), "rows")).toEqual({ min: 1, max: MAX_SHELVES });
    expect(dimensionRange(designOf("cabinet"), "cols")).toEqual({ min: 1, max: MAX_POSITIONS });
  });

  it("take the zones along: the same zones, still splitting every shelf, and say so", () => {
    const dual = designOf("cooler_dual");
    const fewer = setDimension(dual, "rows", 4);
    expect(fewer.rezoned).toBe(true);
    expect(fewer.design.zones.map((z) => [z.fromRow, z.toRow, z.purpose, z.targetTempC])).toEqual([
      [1, 2, "serving", 8],
      [3, 4, "storage", 12],
    ]);
    expect(checkZones(STORAGE_TEMPLATES.cooler_dual, 4, fewer.design.zones)).toBeNull();
    // positions never move a zone
    expect(setDimension(dual, "cols", 3).rezoned).toBe(false);
  });
});

describe("temperature zones", () => {
  it("come in the template's number, with its default split", () => {
    const dual = designOf("cooler_dual");
    expect(maxZones(dual)).toBe(2);
    expect(setZoneCount(dual, 0).zones).toEqual([]);
    const one = setZoneCount(dual, 1);
    expect(one.zones).toHaveLength(1);
    expect(one.zones[0]).toMatchObject({ fromRow: 1, toRow: 8 });
    expect(setZoneCount(one, 5).zones).toHaveLength(2);
    expect(maxZones(designOf("cooler_single"))).toBe(1);
    expect(maxZones(designOf("rack_classic"))).toBe(0);
    expect(setZoneCount(designOf("rack_classic"), 1).zones).toEqual([]);
  });

  it("split the shelves where the person says, each zone at least one shelf", () => {
    const dual = designOf("cooler_dual");
    expect(setZoneSplit(dual, 6).zones.map((z) => [z.fromRow, z.toRow])).toEqual([
      [1, 6],
      [7, 8],
    ]);
    expect(setZoneSplit(dual, 99).zones[0]!.toRow).toBe(7);
    expect(setZoneSplit(dual, 0).zones[0]!.toRow).toBe(1);
  });

  it("are set to a temperature in half degrees within the domain's range, or to none: never a reading", () => {
    const dual = designOf("cooler_dual");
    expect(setZoneTemp(dual, 1, 12.3).zones[1]!.targetTempC).toBe(12.5);
    expect(setZoneTemp(dual, 1, 40).zones[1]!.targetTempC).toBe(22);
    expect(setZoneTemp(dual, 1, 0).zones[1]!.targetTempC).toBe(3);
    expect(setZoneTemp(dual, 0, null).zones[0]!.targetTempC).toBeNull();
    expect(setZonePurpose(dual, 0, "storage").zones[0]!.purpose).toBe("storage");
    expect(startTemp(dual, 0)).toBe(8);
    expect(startTemp(dual, 1)).toBe(12);
    // whatever the person sets, the design stays one the schema saves
    const set = setZoneTemp(setZoneSplit(setZoneTemp(dual, 0, null), 3), 1, 17.5);
    expect(designConfig(set)).not.toBeNull();
  });
});

describe("whether this server saves a design", () => {
  it("only when it says it writes layouts and its database is not without what they are saved with", () => {
    expect(designWrites(caps())).toBe(true);
    expect(designWrites(caps({ schema: { reads: "ready", writes: "unverified" } }))).toBe(true);
    expect(designWrites(caps({ writes: false }))).toBe(false);
    expect(designWrites(caps({ schema: { reads: "ready", writes: "missing" } }))).toBe(false);
    // a closed API, an older server, no answer
    expect(designWrites(null)).toBe(false);
    expect(designWrites(undefined)).toBe(false);
  });

  it("decides the preview: the cooler as it will be saved, or the plain place it will be made as", () => {
    const dual = designOf("cooler_dual");
    expect(previewCooler(dual, true)).toEqual({
      builtIn: false,
      tone: TONES.graphite,
      door: "glass",
      light: "warm",
      zones: dual.zones,
    });
    expect(previewCooler(designOf("cooler_undercounter"), true)?.builtIn).toBe(true);
    expect(previewCooler(dual, false)).toBeNull();
    expect(previewCooler(designOf("rack_classic"), true)).toBeNull();
  });
});

describe("a wine fridge of the list", () => {
  it("fills in a design the form can go on from and the server saves, for every model", () => {
    for (const model of FRIDGE_MODELS) {
      const design = designOfFridge(model);
      expect(designConfig(design), model.id).not.toBeNull();
      // the size can also be made plain, and both steppers stand within their limits
      expect(design.rows).toBeLessThanOrEqual(MAX_SHELVES);
      expect(design.cols).toBeLessThanOrEqual(MAX_POSITIONS);
      for (const field of ["rows", "cols"] as const) {
        const { min, max } = dimensionRange(design, field);
        expect(design[field]).toBeGreaterThanOrEqual(min);
        expect(design[field]).toBeLessThanOrEqual(max);
      }
      expect(differsFromFridge(design, model)).toBe(false);
      const holds = narrowerRows(model).reduce((n, s) => n + design.cols - s.bottles, 0);
      expect(design.rows * design.cols - holds).toBe(model.bottles);
    }
  });

  it("is told apart once its size or zones are changed, not when a zone is given a use or a temperature", () => {
    const model = fridgeModel("liebherr-wtes-1672")!;
    const design = designOfFridge(model);
    expect(narrowerRows(model)).toEqual([
      { row: 1, bottles: 6 },
      { row: 3, bottles: 6 },
      { row: 5, bottles: 6 },
    ]);
    expect(differsFromFridge(setZoneTemp(design, 0, 8), model)).toBe(false);
    expect(differsFromFridge(setZonePurpose(design, 0, "storage"), model)).toBe(false);
    expect(differsFromFridge(setZoneSplit(design, 3), model)).toBe(true);
    expect(differsFromFridge(setZoneCount(design, 1), model)).toBe(true);
    expect(differsFromFridge(setDimension(design, "cols", 6).design, model)).toBe(true);
    expect(differsFromFridge(designOf("cooler_single"), model)).toBe(true);
  });
});

describe("the form's own steps", () => {
  const ID = "haier-hws77gdau1";
  const filled = designOfFridge(fridgeModel(ID)!);

  it("a model fills in its shelves, spots and zones, and is remembered while they are changed", () => {
    const picked = pickFridge(firstStep(), ID);
    expect(picked).toMatchObject({ design: filled, fridge: ID });
    const fewer = nextStep(picked, setDimension(filled, "rows", 5).design);
    expect(fewer).toMatchObject({ design: { rows: 5 }, fridge: ID });
    // choosing it again fills it in again; an unknown one changes nothing
    expect(pickFridge(fewer, ID).design).toEqual(filled);
    expect(pickFridge(fewer, "no-such-fridge")).toBe(fewer);
  });

  it("Undo brings the design and the model back together, one step at a time", () => {
    const other = "liebherr-wtes-1672";
    const first = pickFridge(firstStep(), ID);
    const second = pickFridge(first, other);
    const changed = nextStep(second, setZoneTemp(second.design, 0, 8));
    expect(undoStep(changed)).toMatchObject({ design: second.design, fridge: other });
    expect(undoStep(undoStep(changed))).toMatchObject({ design: filled, fridge: ID });
    expect(undoStep(undoStep(undoStep(changed)))).toEqual(firstStep());
    const start = firstStep();
    expect(undoStep(start)).toBe(start);
  });

  it("another kind of place starts from its own defaults without the model, and Undo brings it back", () => {
    const picked = pickFridge(firstStep(), ID);
    const rack = pickType(picked, "rack_classic");
    expect(rack).toMatchObject({ design: designOf("rack_classic"), fridge: null });
    expect(undoStep(rack)).toMatchObject({ design: filled, fridge: ID });
  });

  it("a tap that changes nothing is no step, and only so many are kept", () => {
    const picked = pickFridge(firstStep(), ID);
    expect(pickFridge(picked, ID)).toBe(picked);
    expect(pickType(picked, filled.type)).toBe(picked);
    expect(nextStep(picked, { ...filled })).toBe(picked);
    let steps = picked;
    for (let i = 0; i < 60; i++) steps = nextStep(steps, { ...filled, rows: (i % 2) + 3 });
    expect(steps.history).toHaveLength(50);
  });

  it("says that the zones moved only for the change that moved them", () => {
    const moved = nextStep(firstStep(), designOf("cooler_dual"), { rezoned: true });
    expect(moved.rezoned).toBe(true);
    expect(nextStep(moved, designOf("cabinet")).rezoned).toBe(false);
    expect(undoStep(moved).rezoned).toBe(false);
  });
});
