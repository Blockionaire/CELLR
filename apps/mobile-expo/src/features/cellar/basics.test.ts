import type { CellarView, RackView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { basicsOf } from "./basics";

const cellar = { items: [{ vintageId: "v1", count: 3 }, { vintageId: "v2" }] } as CellarView;
const racks = {
  units: [
    {
      label: "Fridge",
      bottles: [
        { vintageId: "v1", row: 2, col: 4 },
        { vintageId: "v2", row: 1, col: 1 },
      ],
    },
    { label: "Rack", bottles: [{ vintageId: "v1", row: 1, col: 3 }] },
  ],
  unplaced: [{ vintageId: "v1" }, { vintageId: "v2" }],
} as unknown as RackView;

describe("a wine whose page is not on the phone", () => {
  it("is what the list and the places know of it: its line, and where each bottle lies", () => {
    expect(basicsOf(cellar, racks, "v1")).toEqual({
      item: cellar.items[0],
      spots: [{ unit: "Fridge", row: 2, col: 4 }, { unit: "Rack", row: 1, col: 3 }, null],
    });
  });

  it("is nothing when the list does not have it, or there is no list", () => {
    expect(basicsOf(cellar, racks, "gone").item).toBeNull();
    expect(basicsOf(undefined, undefined, "v1")).toEqual({ item: null, spots: [] });
  });
});
