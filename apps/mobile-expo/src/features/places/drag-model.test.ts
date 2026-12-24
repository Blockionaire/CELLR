import type { PlacedBottle, RackUnit, RackView } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  arrived,
  canLand,
  EDGE,
  EDGE_SPEED,
  edgeSpeed,
  freeSpotsIn,
  hasShifted,
  heldBack,
  letGo,
  mapSize,
  middleOf,
  notReadYet,
  partShown,
  PITCH,
  PRESS_SLACK,
  samePart,
  sameCell,
  scrolledTo,
  SHELF_NUMBER,
  SHELF_PITCH,
  shownWith,
  spotAt,
  wasPress,
  withDrop,
  type Drop,
} from "./drag-model";
import { shelvesOf } from "./model";

const bottle = (id: string, row: number | null, col: number | null): PlacedBottle => ({
  bottleId: id,
  vintageId: `v-${id}`,
  producer: "Domaine",
  wineName: id,
  type: "red",
  year: 2019,
  region: null,
  countryCode: "FR",
  row,
  col,
  image: null,
});
const unit = (id: string, rows: number, cols: number, bottles: PlacedBottle[]): RackUnit =>
  ({
    id,
    label: id,
    kind: "rack",
    rows,
    cols,
    capacity: rows * cols,
    used: bottles.length,
    free: rows * cols - bottles.length,
    bottles,
  }) as unknown as RackUnit;

const view = (): RackView => ({
  units: [
    unit("rack", 3, 4, [bottle("ann", 1, 1), bottle("ben", 2, 3)]),
    unit("fridge", 2, 2, [bottle("cas", 1, 1)]),
  ],
  unplaced: [bottle("dee", null, null)],
});
const drop = (id: string, to: { row: number; col: number }, from = view()): Drop => {
  const plan = letGo(from, "rack", id, to);
  if (!canLand(plan)) throw new Error("nothing to send");
  return plan;
};
const where = (v: RackView, id: string) => {
  for (const u of v.units) {
    const b = u.bottles.find((x) => x.bottleId === id);
    if (b) return `${u.id} ${b.row}:${b.col}`;
  }
  return v.unplaced.some((b) => b.bottleId === id) ? "no place" : "gone";
};

describe("the spot under the finger", () => {
  it("is the one whose middle it is on, in every corner of the largest place", () => {
    const size = { rows: 30, cols: 30 };
    for (const at of [
      { row: 1, col: 1 },
      { row: 1, col: 30 },
      { row: 17, col: 9 },
      { row: 30, col: 1 },
      { row: 30, col: 30 },
    ])
      expect(spotAt(middleOf(at), size)).toEqual(at);
  });

  it("leaves no dead space between spots and shelves, and is nothing outside them", () => {
    const size = { rows: 2, cols: 2 };
    const { x, y } = middleOf({ row: 1, col: 1 });
    expect(spotAt({ x: x + PITCH / 2 - 0.1, y }, size)).toEqual({ row: 1, col: 1 });
    expect(spotAt({ x: x + PITCH / 2 + 0.1, y }, size)).toEqual({ row: 1, col: 2 });
    expect(spotAt({ x, y: y + SHELF_PITCH - 30 }, size)).toEqual({ row: 1, col: 1 }); // on the board
    expect(spotAt({ x: SHELF_NUMBER - 1, y }, size)).toBeNull(); // the shelf's number
    expect(spotAt({ x, y: 5 }, size)).toBeNull(); // the positions' numbers
    const { width, height } = mapSize(size);
    expect(spotAt({ x: width + 1, y }, size)).toBeNull();
    expect(spotAt({ x, y: height + 1 }, size)).toBeNull();
    expect(spotAt({ x: -500, y: -500 }, size)).toBeNull();
  });

  it("is where the map draws it: both use the same numbers", () => {
    const map = readFileSync(join(__dirname, "spot-map.tsx"), "utf8");
    for (const drawn of [
      "corner: { width: SHELF_NUMBER, height: COL_NUMBER }",
      "colNumber: { width: PITCH, height: COL_NUMBER,",
      "cell: { width: PITCH, height: SPOT,",
      "height: BOARD.height,",
      "marginTop: BOARD.above,",
      "marginBottom: BOARD.below,",
    ])
      expect(map).toContain(drawn);
    expect(map).not.toMatch(/const (SPOT|GAP|PITCH|SHELF_NUMBER|COL_NUMBER) =/);
  });
});

describe("the free spots that light up", () => {
  const whole = { fromRow: 1, toRow: 3, fromCol: 1, toCol: 4 };

  it("are the free ones of the part that shows", () => {
    const small = unit("small", 3, 4, [bottle("ann", 1, 1), bottle("bob", 2, 3)]);
    expect(freeSpotsIn(small, whole)).toHaveLength(10);
    expect(freeSpotsIn(small, { fromRow: 1, toRow: 1, fromCol: 1, toCol: 2 })).toEqual([
      { row: 1, col: 2 },
    ]);
    expect(
      freeSpotsIn(unit("full", 1, 1, [bottle("ann", 1, 1)]), { ...whole, toRow: 1, toCol: 1 }),
    ).toEqual([]);
  });

  it("are the shelves and positions on the screen, and one more on every side", () => {
    const large = { rows: 30, cols: 30 };
    const from = middleOf({ row: 10, col: 5 });
    const to = middleOf({ row: 20, col: 11 });
    expect(partShown(large, from, to)).toEqual({ fromRow: 9, toRow: 21, fromCol: 4, toCol: 12 });
    expect(partShown(large, { x: -20, y: -300 }, middleOf({ row: 2, col: 2 }))).toEqual({
      fromRow: 1,
      toRow: 3,
      fromCol: 1,
      toCol: 3,
    });
    expect(partShown({ rows: 3, cols: 4 }, { x: -99, y: -99 }, { x: 999, y: 999 })).toEqual(whole);
    // scrolled away
    expect(partShown({ rows: 3, cols: 4 }, { x: 0, y: 900 }, { x: 300, y: 1500 })).toBeNull();
  });

  it("stay a screenful in the largest place", () => {
    const part = partShown({ rows: 30, cols: 30 }, { x: 0, y: 400 }, { x: 390, y: 1100 })!;
    expect(freeSpotsIn(unit("empty", 30, 30, []), part).length).toBeLessThan(150);
  });

  it("change only when another shelf or position comes into view", () => {
    expect(samePart(whole, { ...whole })).toBe(true);
    expect(samePart(whole, { ...whole, toRow: 4 })).toBe(false);
    expect(samePart(null, whole)).toBe(false);
    expect(samePart(null, null)).toBe(true);
  });
});

describe("a rack that moves on its page under a held bottle", () => {
  const stand = { x: 20, y: 240, width: 350 };
  it("has shifted when a line above it appeared or went, not by rounding", () => {
    expect(hasShifted(stand, { ...stand, y: 240.4 })).toBe(false);
    expect(hasShifted(stand, { ...stand, y: 301 })).toBe(true);
    expect(hasShifted(stand, { ...stand, width: 700 })).toBe(true);
  });
});

describe("a press that never became a drag", () => {
  it("has a few points of slack", () => {
    expect(wasPress(0)).toBe(true);
    expect(wasPress(PRESS_SLACK)).toBe(true);
    expect(wasPress(PRESS_SLACK + 1)).toBe(false);
  });
});

describe("scrolling at an edge", () => {
  it("rests in the middle, starts slowly near an edge and is fastest on it and beyond", () => {
    expect(edgeSpeed(400, 0, 800)).toBe(0);
    expect(edgeSpeed(EDGE, 0, 800)).toBe(0);
    expect(edgeSpeed(EDGE / 2, 0, 800)).toBeCloseTo(-EDGE_SPEED / 4);
    expect(edgeSpeed(0, 0, 800)).toBe(-EDGE_SPEED);
    expect(edgeSpeed(-90, 0, 800)).toBe(-EDGE_SPEED);
    expect(edgeSpeed(800 - EDGE / 2, 0, 800)).toBeCloseTo(EDGE_SPEED / 4);
    expect(edgeSpeed(900, 0, 800)).toBe(EDGE_SPEED);
  });

  it("always leaves a middle at rest, however small the frame", () => {
    expect(edgeSpeed(50, 0, 100)).toBe(0);
    expect(edgeSpeed(10, 0, 0)).toBe(0);
  });

  it("stays within the content, and never jumps from where it stands", () => {
    expect(scrolledTo(100, 8, 300)).toBe(108);
    expect(scrolledTo(298, 8, 300)).toBe(300);
    expect(scrolledTo(3, -8, 300)).toBe(0);
    expect(scrolledTo(0, 8, 0)).toBe(0);
    expect(scrolledTo(-40, -8, 300)).toBe(-40); // resting under a header's inset
    expect(scrolledTo(330, 8, 300)).toBe(330); // resting above a tab bar's inset
  });
});

describe("letting go", () => {
  it("on a free spot moves the bottle there, from the rack or from no place", () => {
    expect(letGo(view(), "rack", "ann", { row: 3, col: 4 })).toMatchObject({
      kind: "move",
      bottle: { bottleId: "ann" },
      unitId: "rack",
      to: { row: 3, col: 4 },
    });
    expect(letGo(view(), "rack", "dee", { row: 1, col: 2 }).kind).toBe("move");
  });

  it("on another bottle swaps the two, with where both were seen", () => {
    expect(letGo(view(), "rack", "ann", { row: 2, col: 3 })).toMatchObject({
      kind: "swap",
      bottle: { bottleId: "ann" },
      from: { row: 1, col: 1 },
      other: { bottleId: "ben" },
      to: { row: 2, col: 3 },
    });
  });

  it("outside, on its own spot, or with the bottle gone sends nothing", () => {
    const back = { kind: "back", why: null };
    expect(letGo(view(), "rack", "ann", null)).toEqual(back);
    expect(letGo(view(), "rack", "ann", { row: 1, col: 1 })).toEqual(back);
    expect(letGo(view(), "rack", "zoe", { row: 1, col: 2 })).toEqual(back);
    expect(letGo(view(), "gone", "ann", { row: 1, col: 2 })).toEqual(back);
    expect(letGo(view(), "rack", "ann", { row: 9, col: 9 })).toEqual(back); // it became smaller meanwhile
  });

  it("of a bottle without a place on a taken spot goes back, and says why", () => {
    const plan = letGo(view(), "rack", "dee", { row: 1, col: 1 });
    expect(plan).toEqual({ kind: "back", why: "noSwap" });
    expect(canLand(plan)).toBe(false);
  });

  it("does not start offline or while a move is being saved", () => {
    expect(heldBack({ offline: false, saving: false })).toBeNull();
    expect(heldBack({ offline: false, saving: true })).toBe("saving");
    expect(heldBack({ offline: true, saving: true })).toBe("offline");
  });
});

describe("the place before the server has answered", () => {
  it("shows a move at once, and counts a bottle that had no place", () => {
    const moved = withDrop(view(), drop("ann", { row: 3, col: 4 }));
    expect(where(moved, "ann")).toBe("rack 3:4");
    expect(moved.units[0]).toMatchObject({ used: 2, free: 10 });
    const placed = withDrop(view(), drop("dee", { row: 1, col: 2 }));
    expect(where(placed, "dee")).toBe("rack 1:2");
    expect(placed.units[0]).toMatchObject({ used: 3, free: 9 });
    expect(placed.unplaced).toEqual([]);
  });

  it("shows a swap at once: both, and nothing else", () => {
    const from = view();
    const swapped = withDrop(from, drop("ann", { row: 2, col: 3 }));
    expect([where(swapped, "ann"), where(swapped, "ben")]).toEqual(["rack 2:3", "rack 1:1"]);
    expect(swapped.units[0]).toMatchObject({ used: 2, free: 10 });
    expect(swapped.units[1]).toBe(from.units[1]);
  });

  it("knows an answer that already has it, and changes nothing then", () => {
    for (const d of [drop("ann", { row: 3, col: 4 }), drop("ann", { row: 2, col: 3 })]) {
      expect(arrived(view(), d)).toBe(false);
      const after = withDrop(view(), d);
      expect(arrived(after, d)).toBe(true);
      expect(withDrop(after, d)).toBe(after);
    }
  });

  it("gives way to an answer in which it is no longer possible", () => {
    const move = drop("ann", { row: 3, col: 4 });
    const swap = drop("ann", { row: 2, col: 3 });
    const taken = withDrop(view(), drop("ben", { row: 3, col: 4 }));
    expect(withDrop(taken, move)).toBe(taken); // the spot was taken meanwhile
    expect(withDrop(taken, swap)).toBe(taken); // the other bottle left its spot
    const elsewhere = withDrop(view(), drop("ann", { row: 1, col: 4 }));
    expect(withDrop(elsewhere, swap)).toBe(elsewhere); // the bottle itself was moved
  });

  it("stays until an answer newer than the server's yes, one drop after the other", () => {
    const first = { drop: drop("ann", { row: 3, col: 4 }), doneAt: 200 };
    const second = {
      drop: drop("ann", { row: 1, col: 2 }, withDrop(view(), first.drop)),
      doneAt: null,
    };
    expect(where(shownWith(view(), [first], 100), "ann")).toBe("rack 3:4");
    expect(where(shownWith(view(), [first], 201), "ann")).toBe("rack 1:1"); // a newer answer decides
    expect(where(shownWith(view(), [first, second], 100), "ann")).toBe("rack 1:2");
    expect(notReadYet([first, second], 201)).toEqual([second]);
    expect(where(shownWith(view(), [], 100), "ann")).toBe("rack 1:1"); // refused: back where it was
  });
});

describe("a spot that did not change", () => {
  it("is the same after the place was read again, and only the two of a move differ", () => {
    const before = shelvesOf(view().units[0]!).flat();
    const again = shelvesOf(view().units[0]!).flat();
    expect(again.every((cell, i) => sameCell(before[i]!, cell))).toBe(true);
    const moved = shelvesOf(withDrop(view(), drop("ann", { row: 3, col: 4 })).units[0]!).flat();
    expect(moved.filter((cell, i) => !sameCell(before[i]!, cell))).toHaveLength(2);
  });
});
