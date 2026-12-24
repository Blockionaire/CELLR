import type { PlacedBottle, RackUnit, RackView } from "@cellr/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A whole drag without a phone: the real RackDrag, over views that answer with the numbers below, and values that only
 * remember. What a person's finger, UIKit and the native side make of it is the README's device test.
 */
vi.mock("react-native", () => {
  class Value {
    constructor(public now: number) {}
    setValue(next: number) {
      this.now = next;
    }
  }
  const animation = (value: Value, { toValue }: { toValue: number }) => ({
    start: (done?: () => void) => {
      value.setValue(toValue);
      done?.();
    },
  });
  const parallel = (all: { start: () => void }[]) => ({
    start: (done?: () => void) => {
      for (const one of all) one.start();
      done?.();
    },
  });
  return {
    Animated: { Value, spring: animation, timing: animation, parallel, View: "View" },
    ScrollView: "ScrollView",
    View: "View",
  };
});
vi.mock("react-native-gesture-handler", () => ({
  GestureDetector: "GestureDetector",
  GestureStateManager: { fail: vi.fn() },
  usePanGesture: vi.fn(),
}));
vi.mock("../../ui/theme", () => ({ makeStyles: () => () => ({}) }));
vi.mock("./feel", () => ({ feel: vi.fn() }));

import { RackDrag } from "./drag";
import { middleOf, type At } from "./drag-model";
import { feel } from "./feel";

const bottle = (id: string, at: At | null): PlacedBottle => ({
  bottleId: id,
  vintageId: `v-${id}`,
  producer: "Domaine",
  wineName: id,
  type: "red",
  year: 2019,
  region: null,
  countryCode: "FR",
  row: at?.row ?? null,
  col: at?.col ?? null,
  image: null,
});
const ann = bottle("ann", { row: 1, col: 1 });
const bob = bottle("bob", { row: 2, col: 2 });
const cas = bottle("cas", null);
const rack: RackUnit = {
  id: "rack",
  label: "Rack",
  kind: "rack",
  rows: 3,
  cols: 4,
  capacity: 12,
  used: 2,
  free: 10,
  bottles: [ann, bob],
} as unknown as RackUnit;
const places = { units: [rack], unplaced: [cas] } as unknown as RackView;

/** Where things are in the window. The page is not scrolled; the rack stands 200 points down its page. */
let rackTop: number;
const view = (box: () => [number, number, number, number]) =>
  ({
    measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) => done(...box()),
  }) as never;

/** A finger on a spot of the rack, moved by so much. */
const on = (at: At, by = { x: 0, y: 0 }) => {
  const { x, y } = middleOf(at);
  return {
    x: x + by.x,
    y: y + by.y,
    absoluteX: 20 + x + by.x,
    absoluteY: rackTop + y + by.y,
  };
};
/** The lift measures first, and so does a check of where the rack stands. */
const settle = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};

const onDrop = vi.fn();
const onBack = vi.fn();
const onPress = vi.fn();
const now = {
  view: places,
  unitId: "rack",
  blocked: null,
  reduced: false,
  onDrop,
  onBack,
  onPress,
} as const;

let drag: RackDrag;
beforeEach(() => {
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn(() => 1),
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  rackTop = 300;
  drag = new RackDrag();
  drag.setLayer(view(() => [0, 100, 390, 700]));
  drag.setGrid(view(() => [20, rackTop, 224, 203]));
  drag.setRackFrame(view(() => [16, rackTop - 4, 358, 211]));
  drag.setPage({ getInnerViewRef: () => view(() => [0, 100, 390, 900]) } as never);
  drag.update(now);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const hold = async (at: At) => {
  drag.holdSpot(on(at));
  await settle();
};

describe("holding, dragging and letting go", () => {
  it("lifts the bottle, lights the free spots, and sends it to the free spot under the finger", async () => {
    await hold({ row: 1, col: 1 });
    expect(drag.shown()).toEqual({ bottle: ann, from: { row: 1, col: 1 }, held: true });
    expect(drag.litPart()).toEqual({ fromRow: 1, toRow: 3, fromCol: 1, toCol: 4 });
    drag.move(on({ row: 3, col: 4 }));
    drag.release(false);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith({
      kind: "move",
      bottle: ann,
      unitId: "rack",
      to: { row: 3, col: 4 },
    });
    expect(drag.shown()).toBeNull();
    expect(drag.litPart()).toBeNull();
    // the gesture's last word changes nothing
    drag.release(true);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for its own spot after a drag around, or when the touch was taken away", async () => {
    await hold({ row: 1, col: 1 });
    drag.move(on({ row: 3, col: 4 }));
    drag.move(on({ row: 1, col: 1 }));
    drag.release(false);
    await hold({ row: 1, col: 1 });
    drag.move(on({ row: 3, col: 4 }));
    drag.release(true);
    expect(onDrop).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
    expect(drag.shown()).toBeNull();
  });
});

describe("a press that takes its time", () => {
  it("does what a tap does, once, with a few points of slack", async () => {
    await hold({ row: 2, col: 2 });
    drag.move(on({ row: 2, col: 2 }, { x: 3, y: -3 }));
    drag.release(false);
    drag.release(true);
    expect(onPress).toHaveBeenCalledExactlyOnceWith(bob, { row: 2, col: 2 });
    expect(onDrop).not.toHaveBeenCalled();
    // the touch's own tap, should it still come, is not a second one
    expect(drag.dragging()).toBe(true);
  });

  it("does so for a bottle without a place too", async () => {
    drag.holdUnplaced(
      cas,
      { x: 5, y: 5, absoluteX: 60, absoluteY: 200 },
      view(() => [55, 195, 90, 44]),
    );
    await settle();
    drag.release(false);
    expect(onPress).toHaveBeenCalledExactlyOnceWith(cas, null);
  });

  it("does not when the bottle may not lift: only the reason is said", async () => {
    drag.update({ ...now, blocked: "offline" });
    await hold({ row: 2, col: 2 });
    expect(onBack).toHaveBeenCalledExactlyOnceWith("offline");
    expect(drag.shown()).toBeNull();
    // a tap from the same touch is swallowed, before and just after it ends
    expect(drag.dragging()).toBe(true);
    drag.release(false);
    expect(drag.dragging()).toBe(true);
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe("a rack that changes under the finger", () => {
  it("puts the bottle back when a line above the rack appears during the drag", async () => {
    await hold({ row: 1, col: 1 });
    drag.move(on({ row: 3, col: 3 }));
    rackTop += 61;
    drag.update(now);
    await settle();
    expect(drag.shown()).toBeNull();
    expect(feel).toHaveBeenLastCalledWith("no");
    drag.release(false);
    expect(onDrop).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });

  it("goes on when the places were read again and the rack stands where it stood", async () => {
    await hold({ row: 1, col: 1 });
    drag.move(on({ row: 3, col: 3 }));
    drag.update(now);
    await settle();
    expect(drag.shown()?.held).toBe(true);
    drag.release(false);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it("lets the page scroll again when the rack goes away", async () => {
    await hold({ row: 1, col: 1 });
    expect(drag.shown()?.held).toBe(true);
    drag.gone();
    expect(drag.shown()).toBeNull();
    drag.release(false);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("goes back only for the strip's own bottle, not for another that left the strip", async () => {
    await hold({ row: 1, col: 1 });
    drag.gone("cas");
    expect(drag.shown()?.held).toBe(true);
    drag.release(true);
    drag.holdUnplaced(
      cas,
      { x: 5, y: 5, absoluteX: 60, absoluteY: 200 },
      view(() => [55, 195, 90, 44]),
    );
    await settle();
    drag.gone("cas");
    expect(drag.shown()).toBeNull();
  });
});
