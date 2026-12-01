import { describe, expect, it } from "vitest";
import { bottlesFor, enoughFor, GATHERINGS, standardBottlesFree } from "./quantity";

describe("bottles for a number of people", () => {
  it("one person still needs a bottle, and two share one", () => {
    expect(bottlesFor(1)).toEqual({ guests: 1, bottles: 1, perWine: [1] });
    expect(bottlesFor(2)).toEqual({ guests: 2, bottles: 1, perWine: [1] });
  });

  it("rounds up, never down: nobody's glass stays empty", () => {
    expect(bottlesFor(3).bottles).toBe(2);
    expect(bottlesFor(9).bottles).toBe(5);
    expect(bottlesFor(7, { gathering: "reception" }).bottles).toBe(3);
  });

  it("is bounded: at most 500 people and 8 wines, at least one of each", () => {
    expect(bottlesFor(500).bottles).toBe(250);
    expect(bottlesFor(5000).guests).toBe(500);
    expect(bottlesFor(0).guests).toBe(1);
    expect(bottlesFor(-3).bottles).toBe(1);
    expect(bottlesFor(10, { wines: 20 }).perWine).toHaveLength(8);
    expect(bottlesFor(10, { wines: 0 }).perWine).toHaveLength(1);
  });

  it("each gathering asks more or less per person, in that order", () => {
    const [dinner, reception, long] = GATHERINGS.map(
      (g) => bottlesFor(40, { gathering: g }).bottles,
    );
    expect(reception!).toBeLessThan(dinner!);
    expect(long!).toBeGreaterThan(dinner!);
  });

  it("a menu's total is at least the single-wine total (each course is rounded up)", () => {
    for (const guests of [1, 2, 5, 8, 13, 60])
      for (const wines of [1, 2, 3, 5, 8])
        expect(bottlesFor(guests, { wines }).bottles).toBeGreaterThanOrEqual(
          bottlesFor(guests).bottles,
        );
  });

  it("enough and short never go negative", () => {
    expect(enoughFor(0, 0)).toEqual({ enough: true, short: 0 });
    expect(enoughFor(3, 10)).toEqual({ enough: true, short: 0 });
    expect(enoughFor(3, 0)).toEqual({ enough: false, short: 3 });
  });
});

describe("bottles free to open, in 75 cl bottles", () => {
  it("without sizes: the count minus the reserved, as before", () => {
    expect(standardBottlesFree(6, 4)).toBe(2);
    expect(standardBottlesFree(2, 9)).toBe(0);
    expect(standardBottlesFree(3, 0, [])).toBe(3);
  });
  it("a magnum is two, a half bottle half of one, rounded down", () => {
    expect(standardBottlesFree(3, 0, [{ ml: 1500, count: 3 }])).toBe(6);
    expect(standardBottlesFree(6, 0, [{ ml: 375, count: 6 }])).toBe(3);
    expect(standardBottlesFree(3, 0, [{ ml: 375, count: 3 }])).toBe(1);
    expect(standardBottlesFree(1, 0, [{ ml: 3000, count: 1 }])).toBe(4);
  });
  it("reserved bottles come off the largest first", () => {
    const mixed = [
      { ml: 375, count: 2 },
      { ml: 1500, count: 1 },
    ];
    expect(standardBottlesFree(3, 1, mixed)).toBe(1);
    expect(standardBottlesFree(3, 2, mixed)).toBe(0);
  });
});
