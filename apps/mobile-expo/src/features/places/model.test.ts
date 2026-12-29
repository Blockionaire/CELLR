import type { PlacedBottle, RackUnit, RackView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  checkNewPlace,
  checkPlaceEdit,
  DOT_MAP_MAX,
  dotMapSize,
  fillShare,
  firstPlace,
  followPlace,
  withoutShelves,
  findBottle,
  holdsBottles,
  placeNamed,
  freeButtons,
  runs,
  shelfSummaries,
  shelvesOf,
  templateFor,
  uniqueName,
  wineLine,
  wontFit,
  type PlaceField,
  type PlaceForm,
} from "./model";

const bottle = (id: string, row: number | null, col: number | null): PlacedBottle => ({
  bottleId: id,
  vintageId: `vintage-${id}`,
  producer: "Domaine Fictif",
  wineName: `Cuvée ${id}`,
  type: "red",
  year: 2019,
  region: null,
  countryCode: "FR",
  row,
  col,
  image: null,
});

const unit = (over: Partial<RackUnit> = {}): RackUnit => {
  const rows = over.rows ?? 2;
  const cols = over.cols ?? 3;
  const bottles = over.bottles ?? [];
  return {
    id: "rack-1",
    label: "Rack",
    kind: "rack",
    rows,
    cols,
    capacity: rows * cols,
    used: bottles.length,
    free: rows * cols - bottles.length,
    bottles,
    ...over,
  };
};

describe("a place as a map", () => {
  it("has every shelf and spot, top to bottom and left to right, with the bottle that lies there", () => {
    const shelves = shelvesOf(unit({ bottles: [bottle("a", 1, 2), bottle("b", 2, 3)] }));
    expect(shelves).toHaveLength(2);
    expect(shelves.map((cells) => cells.map((c) => `${c.row}:${c.col}`))).toEqual([
      ["1:1", "1:2", "1:3"],
      ["2:1", "2:2", "2:3"],
    ]);
    expect(shelves[0]![1]!.bottle?.bottleId).toBe("a");
    expect(shelves[1]![2]!.bottle?.bottleId).toBe("b");
    expect(shelves.flat().filter((c) => c.bottle === null)).toHaveLength(4);
  });

  it("draws a 30 by 30 place, 900 spots, without searching the bottles once per spot", () => {
    const bottles = Array.from({ length: 450 }, (_, i) =>
      bottle(`b${i}`, Math.floor(i / 30) + 1, (i % 30) + 1),
    );
    const big = unit({ rows: 30, cols: 30, bottles });
    const started = performance.now();
    const shelves = shelvesOf(big);
    expect(performance.now() - started).toBeLessThan(50);
    expect(shelves.flat()).toHaveLength(900);
    expect(shelves.flat().filter((c) => c.bottle)).toHaveLength(450);
  });

  it("reads a shelf as its bottles and its free spots in runs", () => {
    const [first, second] = shelfSummaries(unit({ cols: 8, bottles: [bottle("a", 1, 5)] }));
    expect(first!.taken.map((c) => c.col)).toEqual([5]);
    expect(runs(first!.free)).toBe("1–4, 6–8");
    expect(runs(second!.free)).toBe("1–8");
  });

  it("writes runs of spot numbers short, whatever their order", () => {
    expect(runs([])).toBe("");
    expect(runs([3])).toBe("3");
    expect(runs([7, 1, 2, 3, 5, 8, 2])).toBe("1–3, 5, 7–8");
  });

  it("gives many free spots a button per run, and a few a button each", () => {
    const each = (free: number[]) => free.map((n) => ({ from: n, to: n }));
    const six = [1, 2, 3, 4, 6, 7];
    expect(freeButtons(six, true)).toEqual(each(six));
    const many = [1, 2, 3, 4, 6, 8, 9, 10];
    expect(freeButtons(many, true)).toEqual([
      { from: 1, to: 4 },
      { from: 6, to: 6 },
      { from: 8, to: 10 },
    ]);
    // where the one spot is what is being chosen, every spot stays a button
    expect(freeButtons(many, false)).toEqual(each(many));
    expect(freeButtons([], true)).toEqual([]);
  });

  it("says how full a place is, from 0 to 1", () => {
    expect(fillShare({ used: 0, capacity: 20 })).toBe(0);
    expect(fillShare({ used: 5, capacity: 20 })).toBe(0.25);
    expect(fillShare({ used: 25, capacity: 20 })).toBe(1);
    expect(fillShare({ used: 0, capacity: 0 })).toBe(0);
  });

  it("names a bottle as the web's racks do, NV for a wine without a year", () => {
    expect(wineLine(bottle("a", 1, 1))).toBe("Domaine Fictif · Cuvée a 2019");
    expect(wineLine({ ...bottle("a", 1, 1), year: null })).toBe("Domaine Fictif · Cuvée a NV");
  });

  it("finds a bottle on its spot, without a place, or gone from the cellar", () => {
    const view: RackView = {
      units: [unit({ bottles: [bottle("a", 1, 1)] })],
      unplaced: [bottle("b", null, null)],
    };
    expect(findBottle(view, "a")).toMatchObject({ kind: "placed", unit: { id: "rack-1" } });
    expect(findBottle(view, "b")).toMatchObject({ kind: "unplaced", bottle: { bottleId: "b" } });
    expect(findBottle(view, "c")).toEqual({ kind: "gone" });
  });
});

describe("a new place, from a template", () => {
  it("starts with the size of the kind's own template, the web's starting grids", () => {
    expect(templateFor("fridge")).toEqual({ rows: 5, cols: 4 });
    expect(templateFor("rack")).toEqual({ rows: 5, cols: 8 });
    expect(templateFor("cabinet")).toEqual({ rows: 4, cols: 6 });
    expect(templateFor("shelving")).toEqual({ rows: 4, cols: 6 });
    expect(templateFor("wall")).toEqual({ rows: 6, cols: 6 });
    expect(templateFor("other")).toEqual({ rows: 4, cols: 6 });
  });

  it("gets a free name: the second wine fridge is “Wine fridge 2”, whatever the case", () => {
    expect(uniqueName("Wine fridge", [])).toBe("Wine fridge");
    expect(uniqueName("Wine fridge", [{ label: "wine fridge" }])).toBe("Wine fridge 2");
    expect(uniqueName("Wine fridge", [{ label: "Wine fridge" }, { label: "Wine fridge 2" }])).toBe(
      "Wine fridge 3",
    );
  });

  it("is checked as the server checks it, and against the other places' names", () => {
    expect(checkNewPlace({ label: " Cellar ", kind: "rack", rows: 5, cols: 8 }, [])).toEqual({
      ok: true,
      place: { label: "Cellar", kind: "rack", rows: 5, cols: 8 },
    });
    expect(checkNewPlace({ label: "  ", kind: "rack", rows: 5, cols: 8 }, [])).toEqual({
      ok: false,
      problem: { kind: "known", key: "giveName" },
    });
    expect(checkNewPlace({ label: "Cellar", kind: "rack", rows: 31, cols: 8 }, [])).toEqual({
      ok: false,
      problem: { kind: "invalid" },
    });
    expect(
      checkNewPlace({ label: "cellar", kind: "rack", rows: 5, cols: 8 }, [{ label: "Cellar" }]),
    ).toEqual({ ok: false, problem: { kind: "nameTaken", name: "cellar" } });
  });

  it("finds the place a lost create made by its exact name", () => {
    const units = [{ label: "Wine fridge" }, { label: "Wine fridge 2" }];
    expect(placeNamed(units, " Wine fridge 2 ")).toBe(units[1]);
    expect(placeNamed(units, "wine fridge")).toBeNull();
  });
});

describe("managing a place", () => {
  const kitchen = unit({
    id: "p1",
    label: "Kitchen",
    rows: 3,
    cols: 4,
    bottles: [bottle("low", 3, 1), bottle("right", 1, 4), bottle("first", 1, 1)],
  });
  const units = [kitchen, unit({ id: "p2", label: "Garage" })];
  const form = { label: "Kitchen", kind: "rack" as const, rows: 3, cols: 4 };
  const base = { id: "p1", ...form };
  const check = (
    over: Partial<PlaceForm>,
    now: RackUnit = kitchen,
    unsure?: ReadonlySet<PlaceField>,
  ) =>
    checkPlaceEdit(
      followPlace({ base, form: { ...form, ...over } }, now, unsure ?? new Set()),
      { unit: now, units },
      unsure,
    );

  it("sends nothing for the name it already has, and refuses an empty or taken one", () => {
    expect(check({ label: " Kitchen " })).toEqual({ ok: "unchanged" });
    expect(check({ label: " Cellar " })).toEqual({ ok: true, patch: { label: "Cellar" } });
    expect(check({ label: " " })).toEqual({
      ok: false,
      problem: { kind: "known", key: "giveName" },
    });
    expect(check({ label: "garage" })).toEqual({
      ok: false,
      problem: { kind: "nameTaken", name: "garage" },
    });
    expect(check({ label: "kitchen" })).toEqual({ ok: true, patch: { label: "kitchen" } });
  });

  it("sends only what changed: the kind, a side of the size", () => {
    expect(check({ kind: "cabinet" })).toEqual({ ok: true, patch: { kind: "cabinet" } });
    expect(check({ rows: 5 })).toEqual({ ok: true, patch: { rows: 5 } });
    expect(check({ cols: 6, label: "Bar" })).toEqual({
      ok: true,
      patch: { cols: 6, label: "Bar" },
    });
    expect(check({ rows: 31 })).toEqual({ ok: false, problem: { kind: "invalid" } });
  });

  it("names the bottles a smaller size leaves without a spot, and sends nothing", () => {
    const left = (over: Partial<PlaceForm>) => {
      const result = check(over);
      return result.ok === "wontFit" ? result.bottles.map((b) => b.bottleId) : result.ok;
    };
    expect(left({ rows: 2 })).toEqual(["low"]);
    expect(left({ cols: 3 })).toEqual(["right"]);
    expect(left({ rows: 2, cols: 3, kind: "cabinet" })).toEqual(["right", "low"]);
    expect(wontFit(kitchen, { rows: 3, cols: 4 })).toEqual([]);
    // Once they are moved, the same size goes through.
    const moved = { ...kitchen, bottles: [bottle("first", 1, 1)] };
    expect(check({ rows: 2, cols: 3 }, moved)).toEqual({ ok: true, patch: { rows: 2, cols: 3 } });
  });

  it("drops a number of shelves entered before the fridge turned out to have zones, unless it may be saved", () => {
    const edit = { base, form: { ...form, label: "Bar", rows: 5 } };
    const kept = withoutShelves(edit, new Set());
    expect(checkPlaceEdit(kept, { unit: kitchen, units })).toEqual({
      ok: true,
      patch: { label: "Bar" },
    });
    expect(withoutShelves(kept, new Set())).toBe(kept); // nothing left to drop
    expect(withoutShelves(edit, new Set(["rows"] as const))).toBe(edit);
  });

  it("does not put back what someone else changed while the form was open", () => {
    const bigger = { ...kitchen, rows: 6, bottles: [bottle("new", 6, 1)] };
    expect(check({ label: "Bar" }, bigger)).toEqual({ ok: true, patch: { label: "Bar" } });
    expect(check({ cols: 5 }, bigger)).toEqual({ ok: true, patch: { cols: 5 } });
  });

  it("shows what someone else changed in a field the person left alone, and keeps what they did change", () => {
    const theirs = { ...kitchen, label: "Bar", rows: 6 };
    const edit = { base, form: { ...form, rows: 4 } };
    const next = followPlace(edit, theirs, new Set());
    expect(next.form).toEqual({ ...form, label: "Bar", rows: 4 });
    expect(followPlace(next, theirs, new Set())).toBe(next); // nothing left to follow
    expect(checkPlaceEdit(next, { unit: theirs, units })).toEqual({ ok: true, patch: { rows: 4 } });
    // Back at the size it had when the form opened, which is not the size it has now: that is sent.
    const back = { ...next, form: { ...next.form, rows: 3 } };
    expect(checkPlaceEdit(back, { unit: theirs, units })).toEqual({ ok: true, patch: { rows: 3 } });
  });

  it("leaves a field alone while an attempt without an answer may have saved it", () => {
    const edit = { base, form: { ...form, rows: 5 } };
    const unsure = new Set<PlaceField>(["rows"]);
    expect(followPlace(edit, { ...kitchen, rows: 8 }, unsure)).toBe(edit);
    const saved = followPlace(edit, { ...kitchen, rows: 5, kind: "cabinet" }, unsure);
    expect(saved.form).toEqual({ ...form, rows: 5, kind: "cabinet" });
    expect(checkPlaceEdit(saved, { unit: kitchen, units }, unsure)).toEqual({
      ok: true,
      patch: { rows: 5 },
    });
  });

  it("sends a field an unanswered attempt may have saved again, also when it is put back", () => {
    const unsure = new Set<PlaceField>(["cols"]);
    expect(check({}, kitchen, unsure)).toEqual({ ok: true, patch: { cols: 4 } });
    expect(check({ cols: 6 }, kitchen, unsure)).toEqual({ ok: true, patch: { cols: 6 } });
  });

  it("knows a place with bottles in it cannot be deleted, as the server refuses it", () => {
    expect(holdsBottles({ used: 0 })).toBe(false);
    expect(holdsBottles({ used: 1 })).toBe(true);
  });
});

describe("the place picker opens on", () => {
  const a = unit({ id: "a", free: 0 });
  const b = unit({ id: "b", free: 2, bottles: [bottle("x", 1, 1)] });
  const c = unit({ id: "c", free: 5 });

  it("the place the bottle is in", () => {
    expect(firstPlace([a, b, c], "x")?.id).toBe("b");
  });

  it("else the first place with a free spot, else the first", () => {
    expect(firstPlace([a, c, b], null)?.id).toBe("c");
    expect(firstPlace([a, c], "not-here")?.id).toBe("c");
    expect(firstPlace([a], null)?.id).toBe("a");
    expect(firstPlace([], null)).toBeNull();
  });
});

describe("a place's dot map", () => {
  it("is 9 points a spot while it fits", () => {
    expect(dotMapSize(3, 5)).toEqual({ width: 45, height: 27, scale: 1 });
    expect(dotMapSize(8, 16)).toEqual({ width: 144, height: 72, scale: 1 });
  });

  it("shrinks a wide or a tall place to fit, keeping its shape", () => {
    for (const [rows, cols] of [
      [1, 30],
      [30, 1],
      [30, 30],
      [12, 20],
    ] as const) {
      const size = dotMapSize(rows, cols);
      expect(size.width).toBeLessThanOrEqual(DOT_MAP_MAX.width + 1e-9);
      expect(size.height).toBeLessThanOrEqual(DOT_MAP_MAX.height + 1e-9);
      expect(size.width / size.height).toBeCloseTo(cols / rows, 9);
    }
    expect(dotMapSize(30, 1).height).toBeCloseTo(72, 9);
  });

  it("is nothing for a place without shelves", () => {
    expect(dotMapSize(0, 4)).toEqual({ width: 0, height: 0, scale: 0 });
  });
});
