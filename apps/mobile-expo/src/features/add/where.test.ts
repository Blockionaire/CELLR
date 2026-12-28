import type { RackUnit } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { choose, LET_GO, lookUp, startWhere } from "./where";

const rack = (over: Partial<RackUnit> = {}): RackUnit => ({
  id: "rack-1",
  label: "Rack",
  kind: "rack",
  rows: 2,
  cols: 3,
  capacity: 6,
  used: 0,
  free: 6,
  bottles: [],
  ...over,
});
const view = { units: [rack()] };
const spot = { unitId: "rack-1", row: 2, col: 3 };
const onSpot = { locationId: "rack-1", slot: { row: 2, col: 3 }, label: "Rack" };
const elsewhere = { locationId: "rack-1", slot: { row: 1, col: 1 }, label: "Rack" };

describe("where the bottles of an add go", () => {
  it("is the empty spot it was opened for, once the places show that it is free", () => {
    expect(startWhere(spot).place).toBeUndefined();
    expect(lookUp(startWhere(spot), view)).toEqual(choose(onSpot));
  });

  it("is for the person to choose when that spot is taken or gone, or there was none", () => {
    const smaller = { units: [rack({ rows: 1 })] };
    expect(lookUp(startWhere(spot), smaller)).toEqual(LET_GO);
    expect(lookUp(startWhere(spot), { units: [] })).toEqual(LET_GO);
    expect(lookUp(startWhere(null), view)).toEqual(LET_GO);
  });

  it("stays what the person picked, however often the step is left and opened again", () => {
    let where = lookUp(startWhere(spot), view);
    where = choose(elsewhere);
    // every time the step opens, and every time the places come in, it is looked up again
    for (let i = 0; i < 3; i += 1) where = lookUp(where, view);
    expect(where.place).toEqual(elsewhere);
    // also "not placed yet", chosen before the places were there
    expect(lookUp(choose(null), view).place).toBeNull();
    expect(lookUp({ place: null, wanted: spot }, view).place).toBeNull();
  });

  it("does not come back to the spot after it was let go", () => {
    expect(lookUp(LET_GO, view)).toBe(LET_GO);
  });
});
