import type { StorageKind, WineType } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  detailOf,
  DIMMED,
  frontDrawing,
  frontLayout,
  MARK_MIN,
  BUSY,
  RING,
  MAX_CELL,
  MIN_CELL,
  mix,
  spotCentre,
  TAP_CELL,
  type SpotFill,
} from "./front-model";

const KINDS: StorageKind[] = ["rack", "cabinet", "shelving", "fridge", "wall", "other"];

const fill = (
  rows: number,
  cols: number,
  at: (row: number, col: number) => Pick<SpotFill, "type" | "lit">,
): SpotFill[] => {
  const out: SpotFill[] = [];
  for (let row = 1; row <= rows; row += 1)
    for (let col = 1; col <= cols; col += 1) out.push({ row, col, ...at(row, col) });
  return out;
};

describe("the size of a place seen from the front", () => {
  it("fits the width without a sideways scroll, within its bounds, for every kind", () => {
    for (const kind of KINDS)
      for (const cols of [1, 4, 6, 8, 12, 30]) {
        const layout = frontLayout(kind, 5, cols, 311);
        expect(layout.size).toBeGreaterThanOrEqual(MIN_CELL);
        expect(layout.size).toBeLessThanOrEqual(MAX_CELL);
        if (layout.size > MIN_CELL) expect(layout.width).toBeLessThanOrEqual(311);
      }
    // a small rack is drawn big enough to tap and to carry the mark; a 30 by 30 one is an overview
    expect(frontLayout("rack", 4, 6, 311).size).toBeGreaterThanOrEqual(MARK_MIN);
    expect(frontLayout("rack", 30, 30, 311).size).toBeLessThan(TAP_CELL);
    // nothing divides by nothing
    expect(frontLayout("rack", 0, 0, 311).size).toBe(MAX_CELL);
  });

  it("fits a 375-point phone too, 30 and even 40 positions wide, by closing its gaps", () => {
    // 375 less the gutters (20) and the card's padding (16)
    for (const cols of [24, 30, 40]) {
      const layout = frontLayout("rack", 30, cols, 303);
      expect(layout.width, `${cols}`).toBeLessThanOrEqual(303);
      expect(layout.size).toBeGreaterThanOrEqual(3);
      const last = spotCentre(layout, 30, cols);
      expect(last.x + layout.size / 2).toBeLessThanOrEqual(layout.width);
      expect(last.y + layout.size / 2).toBeLessThanOrEqual(layout.height);
    }
  });

  it("draws fewer details as spots get smaller", () => {
    expect(detailOf(44)).toBe("full");
    expect(detailOf(14)).toBe("simple");
    expect(detailOf(9)).toBe("dot");
  });
});

describe("the drawing", () => {
  it("presses the CELLR mark into every bottle's capsule where a spot is big enough, and leaves it out below", () => {
    const big = frontLayout("rack", 4, 6, 311);
    const spots = fill(4, 6, (row) => ({ type: row === 1 ? "red" : null, lit: null }));
    const drawing = frontDrawing("rack", big, spots);
    expect(drawing.marks).toHaveLength(6);
    for (const m of drawing.marks) {
      expect(m.h).toBeLessThan(big.size);
      expect(m.opacity).toBe(1);
    }
    // a tall place (more than BUSY spots) is drawn simpler and without the mark, so it stays light
    const tall = frontLayout("rack", 30, 9, 311);
    expect(9 * 30).toBeGreaterThan(BUSY);
    expect(tall.size).toBeGreaterThanOrEqual(MARK_MIN);
    expect(tall.marks).toBe(false);
    expect(tall.detail).toBe("simple");
    const tallDrawing = frontDrawing(
      "rack",
      tall,
      fill(30, 9, () => ({ type: "red", lit: null })),
    );
    expect(tallDrawing.marks).toEqual([]);
    expect(tallDrawing.shapes.length).toBeLessThanOrEqual(2 * 270 + 10);
    expect(frontLayout("fridge", 12, 8, 311).marks).toBe(true);
    const small = frontLayout("rack", 4, 14, 311);
    expect(small.size).toBeLessThan(MARK_MIN);
    expect(
      frontDrawing(
        "rack",
        small,
        fill(4, 14, () => ({ type: "red", lit: null })),
      ).marks,
    ).toEqual([]);
  });

  it("dims what a highlight leaves out, mark and all, and rings what it lights", () => {
    const layout = frontLayout("cabinet", 2, 3, 311);
    const spots = fill(2, 3, (row, col) => ({
      type: "white",
      lit: row === 1 ? col === 1 : null,
    }));
    const drawing = frontDrawing("cabinet", layout, spots);
    expect(drawing.rings).toHaveLength(1);
    expect(drawing.marks.filter((m) => m.opacity === DIMMED)).toHaveLength(2);
    expect(drawing.shapes.some((s) => s.opacity === DIMMED)).toBe(true);
  });

  it("tells the kinds of wine apart by more than colour: a cage, a drop of wax, a half bottle", () => {
    const layout = frontLayout("rack", 1, 1, 311);
    const one = (type: WineType) =>
      frontDrawing("rack", layout, [{ row: 1, col: 1, type, lit: null }]);
    const red = one("red").shapes.length;
    expect(one("sparkling").shapes.length).toBeGreaterThan(red + 3);
    expect(one("fortified").shapes.length).toBe(red + 1);
    const glass = (type: WineType) =>
      Math.max(
        ...one(type)
          .shapes.filter((s) => s.type === "circle" && s.fill === `url(#glass-${type})`)
          .map((s) => (s.type === "circle" ? s.r : 0)),
      );
    expect(glass("dessert")).toBeLessThan(glass("red"));
  });

  it("lights a dot itself at the smallest size, rather than ringing it, and rims every dot with its glass", () => {
    const layout = frontLayout("rack", 30, 30, 311);
    expect(layout.detail).toBe("dot");
    const spots = fill(30, 30, (row) => ({ type: "red", lit: row === 1 }));
    const drawing = frontDrawing("rack", layout, spots);
    expect(drawing.rings).toEqual([]);
    const dots = drawing.shapes.filter((s) => s.fill === "url(#foil-red)");
    expect(dots.filter((s) => s.stroke === RING)).toHaveLength(30);
    expect(dots.every((s) => s.stroke && s.strokeWidth)).toBe(true);
    // a sparkling wine keeps its pale cork, told apart from a white
    const one = (type: WineType) =>
      frontDrawing("rack", layout, [{ row: 1, col: 1, type, lit: null }]).shapes.length;
    expect(one("sparkling")).toBe(one("white") + 1);
  });

  it("draws a storage kind or a wine type it does not know as a plain one, never throws", () => {
    const kind = "cellar-door" as StorageKind;
    const type = "kombucha" as WineType;
    const layout = frontLayout(kind, 2, 2, 311);
    const drawing = frontDrawing(
      kind,
      layout,
      fill(2, 2, () => ({ type, lit: true })),
    );
    expect(drawing.shapes.some((s) => s.fill === "url(#foil-plain)")).toBe(true);
    const ids = new Set(drawing.gradients.map((g) => g.id));
    for (const s of drawing.shapes)
      if (s.fill?.startsWith("url(#")) expect(ids).toContain(s.fill.slice(5, -1));
    expect(drawing.marks.every((m) => /^#[0-9a-f]{6}$/.test(m.face))).toBe(true);
  });

  it("draws an empty spot as a place for a bottle: a hollow, a shelf's cradle, or a wall mount's pegs", () => {
    const empty = (kind: StorageKind) =>
      frontDrawing(kind, frontLayout(kind, 1, 1, 311), [{ row: 1, col: 1, type: null, lit: null }]);
    expect(empty("rack").shapes.some((s) => s.fill === "url(#hollow)")).toBe(true);
    expect(empty("fridge").shapes.some((s) => s.fill === "url(#cradle)")).toBe(true);
    expect(empty("wall").shapes.filter((s) => s.type === "circle")).toHaveLength(2);
    expect(empty("rack").marks).toEqual([]);
  });

  it("gives every gradient a shape uses, and a fridge its door and shelves", () => {
    for (const kind of KINDS) {
      const drawing = frontDrawing(
        kind,
        frontLayout(kind, 3, 4, 311),
        fill(3, 4, (row, col) => ({
          type: (["red", "white", "rose", "sparkling", "orange", "dessert", "fortified"] as const)[
            (row * 4 + col) % 7
          ]!,
          lit: null,
        })),
      );
      const ids = new Set(drawing.gradients.map((g) => g.id));
      for (const s of drawing.shapes)
        for (const paint of [s.fill, s.stroke])
          if (paint?.startsWith("url(#")) expect(ids).toContain(paint.slice(5, -1));
    }
    const fridge = frontDrawing("fridge", frontLayout("fridge", 3, 4, 311), []);
    expect(fridge.shapes.filter((s) => s.fill === "url(#board)")).toHaveLength(2);
  });

  it("keeps a 30 by 30 place to a shape or two a spot, so it draws without a stutter", () => {
    const layout = frontLayout("rack", 30, 30, 311);
    const drawing = frontDrawing(
      "rack",
      layout,
      fill(30, 30, (row, col) => ({ type: (row + col) % 3 ? "red" : null, lit: null })),
    );
    expect(drawing.shapes.length).toBeLessThanOrEqual(900 + 10);
    expect(drawing.marks).toEqual([]);
  });

  it("mixes colours", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("#123456", "#123456", 0.3)).toBe("#123456");
  });
});

describe("a wine cooler built on the website", () => {
  const dual = {
    builtIn: false,
    tone: "#2c2f34",
    door: "glass" as const,
    light: "warm" as const,
    zones: [
      { fromRow: 1, toRow: 3, targetTempC: 8 },
      { fromRow: 4, toRow: 8, targetTempC: 12.5 },
    ],
  };

  it("has a head with a display, an insulated bar between its zones and a foot, and still fits the width", () => {
    const plain = frontLayout("fridge", 8, 6, 311);
    const layout = frontLayout("fridge", 8, 6, 311, dual);
    expect(layout.width).toBe(plain.width);
    expect(layout.barsAfter).toEqual([3]);
    expect(layout.height).toBe(plain.height + layout.top + layout.foot + layout.bar);
    // every spot lies inside the inside: under the head, clear of the bar, over the foot
    const bottom3 = spotCentre(layout, 3, 1).y + layout.size / 2;
    const top4 = spotCentre(layout, 4, 1).y - layout.size / 2;
    expect(top4 - bottom3).toBeGreaterThanOrEqual(layout.bar + layout.board);
    expect(spotCentre(layout, 1, 1).y - layout.size / 2).toBeGreaterThan(layout.top);
    expect(spotCentre(layout, 8, 1).y + layout.size / 2).toBeLessThan(layout.height - layout.foot);
  });

  it("shows on its displays what each zone is SET to, top zone on the head, and a glass door over it", () => {
    const layout = frontLayout("fridge", 8, 6, 311, dual);
    const drawing = frontDrawing(
      "fridge",
      layout,
      fill(8, 6, () => ({ type: "red", lit: null })),
      dual,
    );
    expect(drawing.displays.map((d) => [d.zone, d.tempC])).toEqual([
      [2, 12.5],
      [1, 8],
    ]);
    const head = drawing.displays.find((d) => d.zone === 1)!;
    expect(head.y).toBeLessThan(layout.top);
    expect(drawing.gradients.some((g) => g.id === "zoneglow")).toBe(true);
    expect(drawing.shapes.filter((s) => s.fill === "url(#zoneglow)")).toHaveLength(2);
    // the pane over the inside
    expect(drawing.shapes.some((s) => s.fill === "#dfe8ef")).toBe(true);
  });

  it("without zones has no setting to show, unlit no light, built in a worktop, and a solid door is left open", () => {
    const single = {
      ...dual,
      zones: [],
      light: "none" as const,
      door: "solid" as const,
      builtIn: true,
    };
    const layout = frontLayout("fridge", 4, 6, 311, single);
    expect(layout.barsAfter).toEqual([]);
    const drawing = frontDrawing(
      "fridge",
      layout,
      fill(4, 6, () => ({ type: null, lit: null })),
      single,
    );
    expect(drawing.displays).toEqual([]);
    expect(drawing.gradients.some((g) => g.id === "zoneglow")).toBe(false);
    expect(drawing.shapes.some((s) => s.fill === "#dfe8ef")).toBe(false);
    expect(drawing.shapes.some((s) => s.fill === "#8f8a83")).toBe(true);
    // the open door's edge along the hinge side, outside every spot
    const edge = drawing.shapes.find(
      (s) => s.type === "rect" && s.x === 0 && s.w < layout.width / 4 && s.h > layout.size,
    );
    expect(edge).toBeDefined();
    if (edge?.type === "rect")
      expect(edge.x + edge.w).toBeLessThan(spotCentre(layout, 1, 1).x - layout.size / 2);
  });

  it("is drawn with a cooler's shelves whatever kind it was filed under", () => {
    const layout = frontLayout("rack", 4, 6, 311, dual);
    expect(layout.board).toBeGreaterThan(0);
    const drawing = frontDrawing(
      "rack",
      layout,
      fill(4, 6, () => ({ type: null, lit: null })),
      {
        ...dual,
        zones: [],
      },
    );
    expect(drawing.shapes.some((s) => s.fill === "url(#cradle)")).toBe(true);
  });
});
