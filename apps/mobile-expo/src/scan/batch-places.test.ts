import type { RackUnit } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  AUTO_PLACE,
  hasSpot,
  placesLeft,
  planPlaces,
  savePlaceOf,
  sendOrder,
  unitsForPicking,
  type PlanItem,
} from "./batch-places";

const unit = (
  id: string,
  rows: number,
  cols: number,
  taken: { row: number; col: number }[] = [],
): RackUnit => ({
  id,
  label: `Place ${id}`,
  kind: "rack",
  rows,
  cols,
  capacity: rows * cols,
  used: taken.length,
  free: rows * cols - taken.length,
  bottles: taken.map((s, i) => ({
    bottleId: `${id}-${i}`,
    vintageId: "v",
    producer: "Other",
    wineName: "Wine",
    type: "red",
    year: 2010,
    region: null,
    countryCode: null,
    row: s.row,
    col: s.col,
    image: null,
  })),
});

const photo = (n: number, over: Partial<PlanItem> = {}): PlanItem => ({
  key: `k${n}`,
  n,
  quantity: 1,
  wine: `wine-${n}`,
  place: AUTO_PLACE,
  ...over,
});

/** Every spot the plan uses, as "place:row:col". */
const spotsOf = (plan: ReturnType<typeof planPlaces>) =>
  [...plan.values()].flatMap((p) =>
    p.kind === "placed" ? p.slots.map((s) => `${p.locationId}:${s.row}:${s.col}`) : [],
  );

describe("the app proposes a place for every bottle", () => {
  it("proposes free spots for every photo, in order, never one spot twice", () => {
    const rack = unit("a", 2, 2, [{ row: 1, col: 1 }]);
    const plan = planPlaces([photo(1), photo(2), photo(3)], [rack]);
    expect([...plan.values()].map((p) => p.kind)).toEqual(["placed", "placed", "placed"]);
    expect(spotsOf(plan)).toEqual(["a:1:2", "a:2:1", "a:2:2"]);
    expect(new Set(spotsOf(plan)).size).toBe(3);
    expect(plan.get("k1")).toMatchObject({ proposed: true, label: "Place a" });
  });

  it("never proposes more bottles than a place has free: a fuller place is passed for one with room", () => {
    const small = unit("a", 1, 2, [{ row: 1, col: 1 }]); // 1 free
    const big = unit("b", 2, 3); // 6 free
    const plan = planPlaces([photo(1, { quantity: 3 }), photo(2)], [small, big]);
    expect(plan.get("k1")).toMatchObject({ locationId: "b", unplaced: 0 });
    const k1 = plan.get("k1");
    expect(k1?.kind === "placed" ? k1.slots : []).toHaveLength(3);
    // the one bottle of photo 2 fits the small place
    expect(plan.get("k2")).toMatchObject({ locationId: "a", slots: [{ row: 1, col: 2 }] });
  });

  it("no place with room for all of a photo's bottles: no proposal, the person chooses", () => {
    const plan = planPlaces([photo(1, { quantity: 5 })], [unit("a", 1, 3)]);
    expect(plan.get("k1")).toEqual({ kind: "none", reason: "noRoom" });
    expect(planPlaces([photo(1)], []).get("k1")).toEqual({ kind: "none", reason: "noPlaces" });
  });

  it("keeps the same wine together, next to the first, when its place has room", () => {
    const a = unit("a", 2, 3);
    const b = unit("b", 2, 3);
    const plan = planPlaces(
      [
        photo(1, { wine: "same", place: { kind: "unit", locationId: "b", label: "Place b" } }),
        photo(2, { wine: "other" }),
        photo(3, { wine: "same" }),
      ],
      [a, b],
    );
    expect(plan.get("k1")).toMatchObject({ locationId: "b", slots: [{ row: 1, col: 1 }] });
    expect(plan.get("k2")).toMatchObject({ locationId: "a" });
    expect(plan.get("k3")).toMatchObject({
      locationId: "b",
      slots: [{ row: 1, col: 2 }],
      proposed: true,
    });
  });
});

describe("the person chooses", () => {
  it("no place, a place (its next free spots) or an exact spot", () => {
    const rack = unit("a", 2, 3);
    const plan = planPlaces(
      [
        photo(1, { place: { kind: "none" } }),
        photo(2, { place: { kind: "unit", locationId: "a", label: "Place a" } }),
        photo(3, {
          place: { kind: "spot", locationId: "a", label: "Place a", row: 2, col: 3 },
        }),
      ],
      [rack],
    );
    expect(plan.get("k1")).toEqual({ kind: "none", reason: "chosen" });
    expect(plan.get("k2")).toMatchObject({ slots: [{ row: 1, col: 1 }], proposed: false });
    expect(plan.get("k3")).toMatchObject({ slots: [{ row: 2, col: 3 }] });
    expect(savePlaceOf(plan.get("k1")!)).toEqual({ locationId: null, slot: null });
    expect(savePlaceOf(plan.get("k3")!)).toEqual({ locationId: "a", slot: { row: 2, col: 3 } });
  });

  it("an exact spot is planned first, so another photo's bottles never take it", () => {
    const rack = unit("a", 1, 3);
    const items = [
      photo(1, { quantity: 2, place: { kind: "unit", locationId: "a", label: "Place a" } }),
      photo(2, { place: { kind: "spot", locationId: "a", label: "Place a", row: 1, col: 1 } }),
    ];
    expect(sendOrder(items).map((i) => i.n)).toEqual([2, 1]);
    const plan = planPlaces(items, [rack]);
    expect(plan.get("k2")).toMatchObject({ slots: [{ row: 1, col: 1 }] });
    expect(plan.get("k1")).toMatchObject({
      slots: [
        { row: 1, col: 2 },
        { row: 1, col: 3 },
      ],
    });
  });

  it("a spot that is taken (in the cellar, or by another photo) clashes, and that photo is held", () => {
    const rack = unit("a", 1, 3, [{ row: 1, col: 3 }]);
    const spot = (row: number, col: number) =>
      ({ kind: "spot", locationId: "a", label: "Place a", row, col }) as const;
    const plan = planPlaces(
      [
        photo(1, { place: spot(1, 3) }),
        photo(2, { place: spot(1, 1) }),
        photo(3, { place: spot(1, 1) }),
      ],
      [rack],
    );
    expect(plan.get("k1")).toMatchObject({ kind: "clash", by: null });
    expect(plan.get("k2")).toMatchObject({ kind: "placed" });
    expect(plan.get("k3")).toMatchObject({ kind: "clash", by: 2 });
    expect(savePlaceOf(plan.get("k3")!)).toBe("hold");
  });

  it("a spot outside the place (it was made smaller) is gone, not taken, and that photo is held", () => {
    const spot = { kind: "spot", locationId: "a", label: "Place a", row: 2, col: 1 } as const;
    const plan = planPlaces([photo(1, { place: spot })], [unit("a", 1, 3)]);
    expect(plan.get("k1")).toEqual({
      kind: "gone",
      label: "Place a",
      slot: { row: 2, col: 1 },
    });
    expect(savePlaceOf(plan.get("k1")!)).toBe("hold");
  });

  it("what the server said is gone stays gone over places read before that, and never longer", () => {
    const lost = [
      { locationId: "a", slot: null },
      { locationId: "b", slot: { row: 2, col: 1 }, readAt: 1000 },
    ];
    const old = placesLeft([unit("a", 1, 3), unit("b", 2, 2)], lost, 1000);
    expect(old.map((u) => u.id)).toEqual(["b"]);
    expect(hasSpot(old[0]!, { row: 1, col: 2 })).toBe(true);
    expect(hasSpot(old[0]!, { row: 2, col: 1 })).toBe(false);
    expect(hasSpot(old[0]!, { row: 2, col: 2 })).toBe(false);
    // no bottle is planned there: two fit, a third does not
    expect(planPlaces([photo(1, { quantity: 2 })], old).get("k1")).toMatchObject({
      kind: "placed",
      unplaced: 0,
    });
    expect(planPlaces([photo(1, { quantity: 3 })], old).get("k1")).toEqual({
      kind: "none",
      reason: "noRoom",
    });
    // read again: that is how it is now, also when it is back at the size it had, and whatever the phone's clock did
    for (const readAt of [2000, 500, null]) {
      const now = placesLeft([unit("a", 1, 3), unit("b", 2, 2)], lost, readAt);
      expect(now.map((u) => u.id)).toEqual(["b"]);
      expect(hasSpot(now[0]!, { row: 2, col: 1 })).toBe(true);
    }
  });

  it("a place that is full leaves the bottles without a spot, and says how many", () => {
    const rack = unit("a", 1, 2, [
      { row: 1, col: 1 },
      { row: 1, col: 2 },
    ]);
    const plan = planPlaces(
      [photo(1, { quantity: 2, place: { kind: "unit", locationId: "a", label: "Place a" } })],
      [rack],
    );
    expect(plan.get("k1")).toMatchObject({ kind: "placed", slots: [], unplaced: 2 });
    expect(savePlaceOf(plan.get("k1")!)).toEqual({ locationId: "a", slot: null });
  });

  it("a place that is gone holds the photo", () => {
    const plan = planPlaces(
      [photo(1, { place: { kind: "unit", locationId: "x", label: "Old" } })],
      [unit("a", 1, 1)],
    );
    expect(plan.get("k1")).toEqual({ kind: "gone", label: "Old" });
  });

  it("the picker shows the other photos' spots as taken, never its own", () => {
    const rack = unit("a", 1, 3);
    const items = [photo(1), photo(2)];
    const plan = planPlaces(items, [rack]);
    const forTwo = unitsForPicking([rack], plan, items, "k2", (n) => `Photo ${n}`);
    expect(forTwo[0]!.bottles.map((b) => [b.producer, b.row, b.col])).toEqual([["Photo 1", 1, 1]]);
    expect(forTwo[0]!.free).toBe(2);
  });

  it("a place or spot the server said is gone is not offered, for a photo or for a bottle added already", () => {
    const units = placesLeft(
      [unit("a", 1, 3), unit("b", 2, 2, [{ row: 2, col: 2 }])],
      [
        { locationId: "a", slot: null },
        { locationId: "b", slot: { row: 2, col: 1 }, readAt: 1 },
      ],
      1,
    );
    const items = [photo(1)];
    const plan = planPlaces(items, units);
    // "" is the summary's: a bottle that was added, and has no spot yet
    for (const [key, free, planned] of [
      ["k1", 2, []],
      ["", 1, [["Photo 1", 1, 1]]],
    ] as const) {
      const shown = unitsForPicking(units, plan, items, key, (n) => `Photo ${n}`, "Gone");
      expect(shown.map((u) => [u.id, u.free])).toEqual([["b", free]]);
      expect(shown[0]!.bottles.map((b) => [b.producer, b.row, b.col])).toEqual([
        ["Other", 2, 2],
        ["Gone", 2, 1],
        ...planned,
      ]);
    }
  });

  it("an added photo whose bottle the places already show is not counted twice", () => {
    // photo 1 is added: the places read show its bottle on (1,1), and the plan holds that spot for it too
    const rack = unit("a", 1, 3, [{ row: 1, col: 1 }]);
    const items = [
      photo(1, {
        fixed: true,
        place: { kind: "spot", locationId: "a", label: "Place a", row: 1, col: 1 },
      }),
      photo(2),
    ];
    const plan = planPlaces(items, [rack]);
    const forTwo = unitsForPicking([rack], plan, items, "k2", (n) => `Photo ${n}`);
    expect(forTwo[0]!.bottles.map((b) => [b.producer, b.row, b.col])).toEqual([["Other", 1, 1]]);
    expect(forTwo[0]!.free).toBe(2);
  });
});
