import type { BottleView, PlacedBottle, RackUnit, RackView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { litBottles, pageIsBehind, winePlaces } from "./wine-places";

const bottle = (
  bottleId: string,
  row: number | null,
  col: number | null,
  vintageId = "mine",
): PlacedBottle => ({
  bottleId,
  vintageId,
  producer: "Domaine Fictif",
  wineName: "Cuvée Exemple",
  type: "red",
  year: 2019,
  region: null,
  countryCode: null,
  row,
  col,
  image: null,
});
const unit = (id: string, bottles: PlacedBottle[]): RackUnit => ({
  id,
  label: id,
  kind: "rack",
  rows: 3,
  cols: 3,
  capacity: 9,
  used: bottles.length,
  free: 9 - bottles.length,
  bottles,
});
const VIEW = {
  units: [
    unit("cabinet", [bottle("late", 2, 1), bottle("early", 1, 3), bottle("other", 1, 1, "x")]),
    unit("empty", [bottle("other-2", 1, 1, "x")]),
    unit("fridge", [bottle("cold", 3, 3)]),
  ],
  unplaced: [bottle("loose", null, null), bottle("other-3", null, null, "x")],
} as RackView;

describe("where a wine lies", () => {
  it("names only the places that hold it, its bottles top to bottom, and the ones without a place", () => {
    const { places, unplaced } = winePlaces(VIEW, "mine");
    expect(places.map((p) => [p.unit.id, p.bottles.map((b) => b.bottleId)])).toEqual([
      ["cabinet", ["early", "late"]],
      ["fridge", ["cold"]],
    ]);
    expect(unplaced.map((b) => b.bottleId)).toEqual(["loose"]);
  });

  it("puts the place of the bottle that was asked for on top, and lights that one alone", () => {
    const found = winePlaces(VIEW, "mine", "cold");
    expect(found.places.map((p) => p.unit.id)).toEqual(["fridge", "cabinet"]);
    expect([...litBottles(found, "cold")]).toEqual(["cold"]);
  });

  it("lights every one when none was asked for, or that one has left its place since", () => {
    const found = winePlaces(VIEW, "mine");
    for (const asked of [null, "loose", "gone"])
      expect([...litBottles(found, asked)].sort()).toEqual(["cold", "early", "late"]);
  });

  it("notices that the wine's page has a bottle elsewhere, one too many or one too few", () => {
    const found = winePlaces(VIEW, "mine");
    const page = [
      ["early", "cabinet", 1, 3],
      ["late", "cabinet", 2, 1],
      ["cold", "fridge", 3, 3],
      ["loose", null, null, null],
    ].map(([id, locationId, row, col]) => ({ id, locationId, row, col }) as unknown as BottleView);
    expect(pageIsBehind({ bottles: page }, found)).toBe(false);
    expect(pageIsBehind({ bottles: page.slice(1) }, found)).toBe(true);
    expect(pageIsBehind({ bottles: [{ ...page[0]!, col: 2 }, ...page.slice(1)] }, found)).toBe(
      true,
    );
    expect(pageIsBehind({ bottles: [...page, { ...page[0]!, id: "extra" }] }, found)).toBe(true);
  });
});
