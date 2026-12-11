import { describe, expect, it } from "vitest";
import { NOW, phaseIn, RACKS, slotsOf, totalValue, VALUE_HISTORY, WINES } from "./data";

/**
 * The prototypes' made-up cellar has to agree with itself: a prototype that shows "at its best" beside a window that
 * says otherwise would be the misleading data the redesign rules out, fictional or not.
 */
describe("prototype data", () => {
  it("every wine's phase is what its drinking window says for the prototypes' year", () => {
    for (const wine of WINES)
      expect([wine.id, wine.phase]).toEqual([wine.id, phaseIn(wine.window, NOW)]);
  });

  it("a drinking window runs forward", () => {
    for (const { id, window: w } of WINES) {
      expect([id, w.start <= w.ready, w.ready <= w.peak, w.peak <= w.fade, w.fade < w.end]).toEqual(
        [id, true, true, true, true],
      );
    }
  });

  it("no two wines lie in the same place, and every bottle with a place fits its rack", () => {
    for (const rack of RACKS) {
      const here = WINES.filter((w) => w.place?.rack === rack.name);
      const filled = slotsOf(rack, here).filter((s) => s.wine).length;
      expect([rack.name, filled]).toEqual([rack.name, here.reduce((n, w) => n + w.bottles, 0)]);
    }
    for (const wine of WINES)
      if (wine.place) expect(RACKS.map((r) => r.name)).toContain(wine.place.rack);
  });

  it("the value line ends at what the cellar adds up to", () => {
    expect(VALUE_HISTORY.at(-1)?.value).toBe(totalValue(WINES));
  });

  it("ids are unique", () => {
    expect(new Set(WINES.map((w) => w.id)).size).toBe(WINES.length);
  });
});
