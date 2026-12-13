import { describe, expect, it } from "vitest";
import { tonightWines, type CellarItem, type DrinkSummary } from "./cellar";
import { drinkUrgency, phaseAtPosition } from "./drink-window";

/** A wine at `position` of a window of ten years: its phase and urgency are the domain's own, never written by hand. */
const drink = (position: number, reliable = true): DrinkSummary => {
  const phase = phaseAtPosition(position);
  const status = {
    phase,
    window: null,
    position,
    yearsUntilOpen: (0 - position) * 10,
    yearsLeft: (1 - position) * 10,
  };
  return {
    source: reliable ? "ai" : "estimate",
    reliable,
    uncertain: false,
    phase,
    from: 2020,
    until: 2030,
    urgency: drinkUrgency(status),
    yearsUntilOpen: status.yearsUntilOpen,
    yearsLeft: status.yearsLeft,
    position,
  };
};

let n = 0;
/** Newest first, like the cellar: build them in that order. */
const item = (name: string, position: number, reliable = true): CellarItem => ({
  vintageId: `v${++n}`,
  wineId: `w${n}`,
  producer: "Producer",
  wineName: name,
  type: "red",
  year: 2019,
  region: null,
  countryCode: "FR",
  count: 1,
  places: [],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: drink(position, reliable),
});
const names = (items: CellarItem[]) => items.map((i) => i.wineName);

describe("the wines Home puts forward for tonight", () => {
  it("at its best comes before drink soon, and drink soon before still opening up", () => {
    const cellar = [item("opening up", 0.1), item("drink soon", 0.9), item("at its best", 0.5)];
    expect(names(tonightWines(cellar))).toEqual(["at its best", "drink soon", "opening up"]);
  });

  it("a wine past its window is never the suggestion, however pressing it is", () => {
    const cellar = [item("past", 1.4), item("at its best", 0.3)];
    // the list of urgency would put it first: that order is another question
    expect(cellar[0]!.drink.urgency).toBeLessThan(cellar[1]!.drink.urgency);
    expect(names(tonightWines(cellar))).toEqual(["at its best"]);
    expect(tonightWines([item("past", 1.4), item("long past", 3)])).toEqual([]);
  });

  it("the last day of the window is still inside it", () => {
    expect(names(tonightWines([item("on the edge", 1)]))).toEqual(["on the edge"]);
    expect(tonightWines([item("just over", 1.01)])).toEqual([]);
  });

  it("a wine whose window has not opened is not suggested", () => {
    expect(tonightWines([item("too young", -0.2)])).toEqual([]);
    expect(names(tonightWines([item("first year", 0)]))).toEqual(["first year"]);
  });

  it("only a window about this very wine counts: the rough table of styles suggests nothing", () => {
    const cellar = [item("guessed peak", 0.5, false), item("guessed opening", 0.1, false)];
    expect(tonightWines(cellar)).toEqual([]);
    expect(names(tonightWines([...cellar, item("known", 0.1)]))).toEqual(["known"]);
  });

  it("within a group: the best years nearly over first, the most pressing first, the furthest along first", () => {
    const cellar = [
      item("peak early", 0.3),
      item("peak late", 0.65),
      item("soon, some time", 0.75),
      item("soon, nearly over", 0.98),
      item("opening, early", 0.05),
      item("opening, further", 0.2),
    ];
    expect(names(tonightWines(cellar, 6))).toEqual([
      "peak late",
      "peak early",
      "soon, nearly over",
      "soon, some time",
      "opening, further",
      "opening, early",
    ]);
  });

  it("at most three, and a better group is never pushed out by a lesser one", () => {
    const cellar = [
      item("opening", 0.1),
      item("soon a", 0.8),
      item("soon b", 0.9),
      item("peak a", 0.4),
      item("peak b", 0.5),
    ];
    expect(names(tonightWines(cellar))).toEqual(["peak b", "peak a", "soon b"]);
    expect(tonightWines(cellar, 1)).toHaveLength(1);
  });

  it("equal wines keep the cellar's order, and the cellar itself is left as it was", () => {
    const cellar = [item("newer", 0.5), item("older", 0.5)];
    const before = names(cellar);
    expect(names(tonightWines(cellar))).toEqual(["newer", "older"]);
    expect(names(cellar)).toEqual(before);
    expect(tonightWines([])).toEqual([]);
  });
});
