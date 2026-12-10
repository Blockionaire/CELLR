import { describe, expect, it } from "vitest";
import { totalBottles, WINES } from "../data";
import { bottlePlaces, lieWords, placeWords, PROTO_RACKS, rackViews } from "./rack-data";

describe("the racks of the prototype cellar", () => {
  const views = rackViews(WINES);

  it("a rack has exactly rows times columns places", () => {
    for (const { rack, slots } of views)
      expect(slots.length, rack.name).toBe(rack.rows * rack.cols);
  });

  it("every bottle with a place lies in a rack, and no place holds two", () => {
    const placed = WINES.filter((w) => w.place && w.bottles > 0);
    const filled = views.reduce((sum, v) => sum + v.filled, 0);
    expect(filled).toBe(totalBottles(placed));
    for (const { rack, slots, filled: count } of views)
      expect(slots.filter((s) => s.wine).length, rack.name).toBe(count);
  });

  it("an empty place stays a place: it is counted, and it holds no wine", () => {
    for (const { slots, filled } of views)
      expect(slots.filter((s) => !s.wine).length).toBe(slots.length - filled);
  });

  it("each rack says how its bottles lie, as Smart Cellar does (neck or label towards you)", () => {
    for (const rack of PROTO_RACKS) expect(["z", "x"]).toContain(rack.lie);
  });

  it("where a wine lies is said in rows and places, and a wine without a place says so", () => {
    const rack = PROTO_RACKS[0]!;
    const base = WINES[0]!;
    expect(placeWords({ ...base, place: undefined } as never, rack)).toBe("Zonder plek");
    const at = (row: number, col: number, bottles: number) =>
      placeWords({ ...base, bottles, place: { rack: rack.name, row, col } } as never, rack);
    expect(at(1, 1, 1)).toBe("rij 1, plek 1");
    expect(at(2, 2, 3)).toBe("rij 2, plek 2 tot 4");
    expect(at(1, rack.cols, 2)).toBe(`rij 1, plek ${rack.cols} tot rij 2, plek 1`);
  });

  it("each bottle of a wine has its own place, in the order they lie, and they agree with the words", () => {
    const rack = PROTO_RACKS[0]!;
    const base = WINES[0]!;
    const wine = (row: number, col: number, bottles: number) =>
      ({ ...base, bottles, place: { rack: rack.name, row, col } }) as never;
    expect(bottlePlaces({ ...base, place: null } as never, rack)).toEqual([]);
    expect(bottlePlaces(wine(2, 2, 3), rack)).toEqual([
      { row: 2, col: 2 },
      { row: 2, col: 3 },
      { row: 2, col: 4 },
    ]);
    // over the end of a row the next bottle is the first of the next row
    expect(bottlePlaces(wine(1, rack.cols, 2), rack)).toEqual([
      { row: 1, col: rack.cols },
      { row: 2, col: 1 },
    ]);
    for (const w of WINES.filter((x) => x.place && x.bottles > 0)) {
      const home = PROTO_RACKS.find((r) => r.name === w.place!.rack)!;
      expect(bottlePlaces(w, home).length, w.name).toBe(w.bottles);
    }
  });

  it("how a bottle lies is said in words only from the rack's own pose", () => {
    expect(lieWords({ lie: "z" })).toBe("hals naar voren");
    expect(lieWords({ lie: "x" })).toBe("etiket naar voren");
  });
});
