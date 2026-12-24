import { describe, expect, it } from "vitest";
import {
  gridLayout,
  linesOf,
  MAX_PICTURE,
  ONE_COLUMN_SCALE,
  staleNoteAt,
  renderCounts,
  startView,
} from "./grid";

describe("the cellar's grid", () => {
  it("has two columns of cards up to the largest text sizes, then one", () => {
    expect(gridLayout(390, 1).columns).toBe(2);
    expect(gridLayout(390, ONE_COLUMN_SCALE - 0.01).columns).toBe(2);
    expect(gridLayout(390, ONE_COLUMN_SCALE).columns).toBe(1);
    expect(gridLayout(390, 3.1).columns).toBe(1);
  });

  it("fills the width between the gutters, with the gap between two cards", () => {
    // 390 − 2 × 20 − 16 = 334, two cards of 167
    expect(gridLayout(390, 1)).toEqual({ columns: 2, cardWidth: 167, pictureHeight: 209 });
    // a small phone: 320 − 40 − 16 = 264
    expect(gridLayout(320, 1).cardWidth).toBe(132);
    expect(gridLayout(0, 1).cardWidth).toBe(0);
  });

  it("never lets one card's picture fill the screen", () => {
    const one = gridLayout(430, 2);
    expect(one.cardWidth).toBe(390);
    expect(one.pictureHeight).toBe(MAX_PICTURE);
    expect(gridLayout(390, 1).pictureHeight).toBeLessThan(MAX_PICTURE);
  });

  it("opens in the list from the largest text sizes on", () => {
    expect(startView(1)).toBe("grid");
    expect(startView(1.35)).toBe("grid");
    expect(startView(ONE_COLUMN_SCALE)).toBe("list");
  });

  it("counts rows of cards, not wines, in the grid", () => {
    expect(renderCounts("grid", 2)).toEqual({ initial: 4, batch: 4 });
    expect(renderCounts("grid", 1)).toEqual({ initial: 3, batch: 3 });
    expect(renderCounts("list", 1)).toEqual({ initial: 12, batch: 10 });
  });
});

describe("the lines one list draws for both views", () => {
  const wines = ["a", "b", "c"].map((vintageId) => ({ vintageId }));

  it("is a wine a line in the list, and a row of cards in the grid", () => {
    expect(linesOf(wines, "list", 2).map((l) => l.items.length)).toEqual([1, 1, 1]);
    expect(linesOf(wines, "grid", 2).map((l) => l.key)).toEqual(["a|b", "c"]);
    expect(linesOf(wines, "grid", 1).map((l) => l.key)).toEqual(["a", "b", "c"]);
    expect(linesOf([], "grid", 2)).toEqual([]);
  });
});

describe("the note that the list may be out of date", () => {
  it("is pinned above the list, in its header at the largest text sizes, and not there while offline", () => {
    expect(staleNoteAt(false, false, 1)).toBeNull();
    expect(staleNoteAt(true, false, 1)).toBe("above");
    expect(staleNoteAt(true, false, ONE_COLUMN_SCALE)).toBe("header");
    // the offline line already says it
    expect(staleNoteAt(true, true, 1)).toBeNull();
    expect(staleNoteAt(true, true, ONE_COLUMN_SCALE)).toBeNull();
  });
});
