import type { PlacedBottle, RackUnit } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { NO_CHANGE, rackChange } from "./arrivals";

const bottle = (bottleId: string, row: number | null, col: number | null): PlacedBottle => ({
  bottleId,
  vintageId: `v-${bottleId}`,
  producer: "Producer",
  wineName: "Wine",
  type: "red",
  year: 2019,
  region: null,
  countryCode: null,
  row,
  col,
  image: null,
});

const unit = (bottles: PlacedBottle[], id = "rack"): RackUnit =>
  ({ id, label: "Rack", rows: 3, cols: 3, bottles }) as unknown as RackUnit;

describe("what changed in a place", () => {
  it("is nothing for the same reading, a reading of the same bottles, or another place", () => {
    const a = unit([bottle("1", 1, 1)]);
    expect(rackChange(a, a)).toBe(NO_CHANGE);
    expect(rackChange(a, unit([bottle("1", 1, 1)]))).toBe(NO_CHANGE);
    expect(rackChange(a, unit([bottle("2", 2, 2)], "other"))).toBe(NO_CHANGE);
  });

  it("is a bottle settling where it came into the place", () => {
    const change = rackChange(
      unit([bottle("1", 1, 1)]),
      unit([bottle("1", 1, 1), bottle("2", 2, 3)]),
    );
    expect([...change.arrived]).toEqual(["2:3"]);
    expect(change.left.size).toBe(0);
  });

  it("is a bottle lifting away from the spot it left the place from", () => {
    const change = rackChange(
      unit([bottle("1", 1, 1), bottle("2", 3, 2)]),
      unit([bottle("1", 1, 1)]),
    );
    expect([...change.left]).toEqual([["3:2", "red"]]);
    expect(change.arrived.size).toBe(0);
  });

  it("is nothing for a bottle that only moved within the place (a drag shows that itself)", () => {
    expect(rackChange(unit([bottle("1", 1, 1)]), unit([bottle("1", 2, 2)]))).toBe(NO_CHANGE);
  });

  it("lets nothing lift away from a spot another bottle took at once", () => {
    const change = rackChange(unit([bottle("1", 1, 1)]), unit([bottle("2", 1, 1)]));
    expect([...change.arrived]).toEqual(["1:1"]);
    expect(change.left.size).toBe(0);
  });

  it("ignores bottles without a spot", () => {
    expect(rackChange(unit([]), unit([bottle("1", null, null)]))).toBe(NO_CHANGE);
  });
});
