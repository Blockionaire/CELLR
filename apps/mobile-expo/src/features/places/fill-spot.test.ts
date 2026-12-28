import type { PlacedBottle, RackUnit, RackView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  bottleToSend,
  findRows,
  listedSizes,
  outcomeOf,
  PAGES_AT_MOST,
  rowsToPlace,
  sizeOf,
  sizesToAsk,
  spotNow,
  type SizesKnown,
} from "./fill-spot";

const bottle = (id: string, over: Partial<PlacedBottle> = {}): PlacedBottle => ({
  bottleId: id,
  vintageId: "v1",
  producer: "Domaine Fictif",
  wineName: "Cuvée Une",
  type: "red",
  year: 2019,
  region: "Bourgogne",
  countryCode: "FR",
  row: null,
  col: null,
  image: null,
  ...over,
});

const rack = (bottles: PlacedBottle[] = [], over: Partial<RackUnit> = {}): RackUnit => ({
  id: "rack-1",
  label: "Rack",
  kind: "rack",
  rows: 2,
  cols: 3,
  capacity: 6,
  used: bottles.length,
  free: 6 - bottles.length,
  bottles,
  ...over,
});

const view = (units: RackUnit[], unplaced: PlacedBottle[] = []): RackView => ({ units, unplaced });
const target = { unitId: "rack-1", row: 2, col: 3 };

describe("the tapped spot, in the newest places", () => {
  it("is free, or holds the bottle that was put there meanwhile", () => {
    expect(spotNow(view([rack([bottle("a", { row: 1, col: 3 })])]), target).kind).toBe("free");
    const now = spotNow(view([rack([bottle("b", { row: 2, col: 3 })])]), target);
    expect(now.kind === "taken" && now.bottle.bottleId).toBe("b");
  });

  it("is gone when its place was deleted or made smaller", () => {
    expect(spotNow(view([]), target)).toEqual({ kind: "gone" });
    expect(spotNow(view([rack([], { rows: 1 })]), target)).toEqual({ kind: "gone" });
    expect(spotNow(view([rack([], { cols: 2 })]), target)).toEqual({ kind: "gone" });
    expect(spotNow(view([rack()]), { ...target, row: 0 })).toEqual({ kind: "gone" });
  });
});

describe("how big a bottle is", () => {
  const known = (over: Partial<SizesKnown> = {}): SizesKnown => ({
    listed: listedSizes([{ vintageId: "v1" }]),
    bottlesOf: () => undefined,
    reading: () => false,
    ...over,
  });
  const twoSizes = [
    { ml: 1500, count: 1 },
    { ml: 750, count: 5 },
  ];
  const mixed = listedSizes([{ vintageId: "v1", formats: twoSizes }]);

  it("is what the places say of it, and then nothing is asked", () => {
    const magnum = bottle("a", { formatMl: 1500 });
    expect(sizeOf(magnum, known())).toBe(1500);
    const all = [magnum, bottle("b", { formatMl: 750 })];
    expect(sizesToAsk(all, undefined)).toEqual({ list: false, pages: [] });
    expect(sizesToAsk(all, mixed)).toEqual({ list: false, pages: [] });
    expect(sizesToAsk([], undefined)).toEqual({ list: false, pages: [] });
  });

  it("is otherwise 75 cl when the cellar's list names no sizes, or the one size it names", () => {
    expect(sizeOf(bottle("a"), known())).toBe(750);
    const magnums = listedSizes([{ vintageId: "v1", formats: [{ ml: 1500, count: 2 }] }]);
    expect(sizeOf(bottle("a"), known({ listed: magnums }))).toBe(1500);
  });

  it("comes from the wine's own page when its bottles are of several sizes", () => {
    const pages = known({
      listed: mixed,
      bottlesOf: (id) => (id === "v1" ? [{ id: "a", formatMl: 1500 }, { id: "b" }] : undefined),
    });
    expect(sizeOf(bottle("a"), pages)).toBe(1500);
    // an answer that does not say it is not read as an ordinary bottle
    expect(sizeOf(bottle("b"), pages)).toBeNull();
    expect(sizeOf(bottle("c"), pages)).toBeNull();
  });

  it("is never guessed: being read, or not known", () => {
    expect(sizeOf(bottle("a"), known({ listed: mixed, reading: (id) => id === "v1" }))).toBe(
      "reading",
    );
    expect(sizeOf(bottle("a"), known({ listed: mixed }))).toBeNull();
    expect(sizeOf(bottle("a"), known({ listed: undefined, reading: (id) => id === null }))).toBe(
      "reading",
    );
    expect(sizeOf(bottle("a"), known({ listed: undefined }))).toBeNull();
    // a list from before this wine was added
    expect(sizeOf(bottle("a"), known({ listed: listedSizes([]) }))).toBeNull();
  });

  it("asks only the pages of wines in several sizes, each once, for bottles that do not say it", () => {
    const listed = listedSizes([
      { vintageId: "v1", formats: twoSizes },
      { vintageId: "v2" },
      { vintageId: "v3", formats: twoSizes },
    ]);
    const unplaced = [
      bottle("a"),
      bottle("b"),
      bottle("c", { vintageId: "v2" }),
      bottle("d", { vintageId: "v3", formatMl: 1500 }),
    ];
    expect(sizesToAsk(unplaced, listed)).toEqual({ list: true, pages: ["v1"] });
    expect(sizesToAsk(unplaced, undefined)).toEqual({ list: true, pages: [] });
  });

  it("asks ten pages at most, however many wines there are; the rest is not known", () => {
    const ids = Array.from({ length: 60 }, (_, i) => `v${i + 1}`);
    const listed = listedSizes(ids.map((vintageId) => ({ vintageId, formats: twoSizes })));
    const unplaced = ids.flatMap((vintageId) => [
      bottle(`${vintageId}-a`, { vintageId }),
      bottle(`${vintageId}-b`, { vintageId }),
    ]);
    const { pages } = sizesToAsk(unplaced, listed);
    expect(PAGES_AT_MOST).toBe(10);
    expect(pages).toEqual(ids.slice(0, 10));
    const answered = known({
      listed,
      bottlesOf: (id) => (pages.includes(id) ? [{ id: `${id}-a`, formatMl: 1500 }] : undefined),
    });
    expect(sizeOf(unplaced[0]!, answered)).toBe(1500);
    expect(sizeOf(unplaced.at(-1)!, answered)).toBeNull();
  });
});

describe("the rows to choose from", () => {
  const six = [
    bottle("a"),
    bottle("b", { vintageId: "v2", year: 2020 }),
    bottle("c"),
    bottle("magnum"),
  ];
  const size = (b: PlacedBottle) => (b.bottleId === "magnum" ? 1500 : 750);

  it("are one per wine, vintage and size, in the server's order", () => {
    expect(rowsToPlace(six, size).map((r) => [r.size, r.bottles.map((b) => b.bottleId)])).toEqual([
      [750, ["a", "c"]],
      [750, ["b"]],
      [1500, ["magnum"]],
    ]);
  });

  it("keep a bottle whose size is not known apart from the ordinary ones", () => {
    const rows = rowsToPlace([bottle("a"), bottle("b")], (b) => (b.bottleId === "b" ? null : 750));
    expect(rows.map((r) => r.size)).toEqual([750, null]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
  });

  it("are found by every word typed, without accents", () => {
    const rows = rowsToPlace(six, size);
    expect(findRows(rows, "cuvee 2020").map((r) => r.bottles[0].bottleId)).toEqual(["b"]);
    expect(findRows(rows, " bourgogne ")).toHaveLength(3);
    expect(findRows(rows, "")).toHaveLength(3);
    expect(findRows(rows, "rioja")).toEqual([]);
    const [nv] = rowsToPlace([bottle("n", { year: null })], size);
    expect(findRows([nv!], "nv")).toHaveLength(1);
  });

  it("send the bottle that was tried before, as long as it is in the row", () => {
    const [row] = rowsToPlace(six, size);
    expect(bottleToSend(row!, null).bottleId).toBe("a");
    expect(bottleToSend(row!, "c").bottleId).toBe("c");
    expect(bottleToSend(row!, "magnum").bottleId).toBe("a");
  });
});

describe("a move whose answer was lost", () => {
  it("went through when the bottle lies in the spot, and stays open while it has no place", () => {
    const there = view([rack([bottle("a", { row: 2, col: 3 })])]);
    expect(outcomeOf(there, target, "a")).toBe("there");
    expect(outcomeOf(view([rack()], [bottle("a")]), target, "a")).toBe("open");
  });

  it("is told apart from a bottle that someone put elsewhere or took out", () => {
    const other = rack([bottle("a", { row: 2, col: 3 })], { id: "rack-2" });
    expect(outcomeOf(view([rack(), other]), target, "a")).toBe("elsewhere");
    expect(outcomeOf(view([rack([bottle("a", { row: 1, col: 3 })])]), target, "a")).toBe(
      "elsewhere",
    );
    expect(outcomeOf(view([rack()]), target, "a")).toBe("gone");
  });
});
