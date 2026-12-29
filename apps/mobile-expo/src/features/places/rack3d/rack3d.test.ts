import { rack3d, type PlacedBottle, type RackUnit, type StorageKind } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  clampOrbit,
  coast,
  eyeOf,
  hitAt,
  hitBox,
  limitsFor,
  MAX_AZIMUTH,
  MAX_ELEVATION,
  MIN_ELEVATION,
  MIN_SPOT,
  moveBy,
  pickBottle,
  project,
  rayThrough,
  spinOf,
  spinning,
  spotOnScreen,
  orbitFor,
  startOrbit,
  STILL,
  tapAt,
  turn,
  zoom,
  type Orbit,
} from "./camera";
import { createDrawLoop, giveUp, MAX_STEP } from "./draw-loop";
import {
  boardsOf,
  bottleBox,
  detailFor,
  displayText,
  FULL_DETAIL_SPOTS,
  rackScene,
  type Board,
} from "./scene-model";
import {
  displayOf,
  flickSpin,
  onDisplay,
  poseOf,
  putBack,
  SHOWCASE_SECONDS,
  stepShowcase,
  takeOut,
  turnedBy,
  type Showcase,
} from "./showcase";
import { createTouches } from "./touches";
import { advance, easeOut, orbitAt, tween } from "./tween";
import { cardScroll, CARD_MARGIN, glBox, MAX_PIXEL_RATIO, msaaFor } from "./view-layout";
import { frontLayout, spotCentre } from "../front-model";

const bottle = (
  id: string,
  row: number | null,
  col: number | null,
  over: Partial<PlacedBottle> = {},
) =>
  ({
    bottleId: id,
    vintageId: `v-${id}`,
    producer: "Producer",
    wineName: "Wine",
    type: "red",
    year: 2015,
    region: null,
    countryCode: null,
    row,
    col,
    image: null,
    ...over,
  }) satisfies PlacedBottle;

const unit = (over: Partial<RackUnit> = {}): RackUnit => {
  const rows = over.rows ?? 3;
  const cols = over.cols ?? 4;
  const bottles = over.bottles ?? [];
  return {
    id: "rack-1",
    label: "Rack",
    kind: "rack",
    rows,
    cols,
    capacity: rows * cols,
    used: bottles.length,
    free: rows * cols - bottles.length,
    bottles,
    ...over,
  };
};

const KINDS: StorageKind[] = ["rack", "cabinet", "shelving", "fridge", "wall", "other"];

const overlaps = (a: Board, box: { min: number[]; max: number[] }) =>
  [0, 1, 2].every(
    (i) =>
      a.at[i]! - a.size[i]! / 2 < box.max[i]! - 1e-9 &&
      a.at[i]! + a.size[i]! / 2 > box.min[i]! + 1e-9,
  );

describe("a place as a 3D scene", () => {
  it("stands an empty place as its own furniture, boards and all, with no bottle in it", () => {
    for (const kind of KINDS) {
      const scene = rackScene(unit({ kind, rows: 3, cols: 4 }));
      expect(scene.bottles).toEqual([]);
      expect(scene.boards.length).toBeGreaterThan(0);
      // the same furniture as when it is full: only the bottles differ
      const full = rackScene(unit({ kind, rows: 3, cols: 4, bottles: [bottle("b-1", 1, 1)] }));
      expect(scene.boards).toEqual(full.boards);
      expect(scene.bounds).toEqual(full.bounds);
    }
  });

  it("lays each kind of wine in its own bottle: a Port bottle for a fortified wine", () => {
    const scene = rackScene(
      unit({
        bottles: [
          bottle("p", 1, 1, { type: "fortified" }),
          bottle("s", 1, 2, { type: "sparkling" }),
          bottle("r", 1, 3, { type: "red" }),
          bottle("w", 1, 4, { type: "white" }),
        ],
      }),
    );
    expect(scene.bottles.map((b) => b.shape)).toEqual([
      "port",
      "champagne",
      "bordeaux",
      "burgundy",
    ]);
  });

  it("puts every bottle in its own spot, where the web's 3D view puts it", () => {
    const scene = rackScene(
      unit({ bottles: [bottle("a", 1, 1), bottle("b", 3, 4, { type: "sparkling" })] }),
    );
    expect(scene.bottles.map((b) => [b.bottleId, b.at])).toEqual([
      ["a", rack3d.slotPosition(1, 1, 3, 4)],
      ["b", rack3d.slotPosition(3, 4, 3, 4)],
    ]);
    expect(scene.bottles[1]!.shape).toBe("champagne");
    // the top left spot is up and to the left of the middle
    expect(scene.bottles[0]!.at[0]).toBeLessThan(0);
    expect(scene.bottles[0]!.at[1]).toBeGreaterThan(0);
  });

  it("leaves out a bottle without a spot, outside the place, or a second one in the same spot", () => {
    const scene = rackScene(
      unit({
        bottles: [
          bottle("none", null, null),
          bottle("outside", 4, 1),
          bottle("zero", 0, 1),
          bottle("half", 1.5, 1),
          bottle("first", 2, 2),
          bottle("second", 2, 2),
        ],
      }),
    );
    expect(scene.bottles.map((b) => b.bottleId)).toEqual(["first"]);
  });

  it.each(KINDS)("builds a %s whose boards never cut through a bottle", (kind) => {
    const rows = 4;
    const cols = 5;
    const bottles = [];
    for (let r = 1; r <= rows; r += 1)
      for (let c = 1; c <= cols; c += 1)
        bottles.push(bottle(`${r}-${c}`, r, c, { type: (r + c) % 2 ? "sparkling" : "red" }));
    const scene = rackScene(unit({ kind, rows, cols, bottles }));
    for (const b of scene.bottles)
      for (const board of scene.boards) expect(overlaps(board, bottleBox(b))).toBe(false);
  });

  it("gives each kind its own furniture: dividers in a rack, lips and a light strip in a fridge", () => {
    const count = (kind: StorageKind, m: Board["material"]) =>
      boardsOf(kind, 3, 4).filter((b) => b.material === m).length;
    // 2 shelves between 3 rows, and 3 dividers between 4 positions, both drawn as shelf wood
    expect(count("rack", "shelf")).toBe(2 + 3);
    expect(count("fridge", "shelf")).toBe(2);
    expect(count("fridge", "lip")).toBe(2);
    expect(count("fridge", "glow")).toBe(1);
    expect(count("rack", "lip") + count("rack", "glow")).toBe(0);
    expect(count("wall", "shelf")).toBe(2);
    for (const kind of KINDS) {
      expect(count(kind, "frame")).toBe(4);
      expect(count(kind, "back")).toBe(1);
    }
  });

  it("draws a big place more lightly, so a 30 by 30 rack stays smooth", () => {
    expect(detailFor(12, 12)).toBe("full");
    expect(FULL_DETAIL_SPOTS).toBe(144);
    expect(detailFor(12, 13)).toBe("light");
    expect(rackScene(unit({ rows: 30, cols: 30 })).detail).toBe("light");
  });

  it("holds every board and bottle inside its bounds", () => {
    const scene = rackScene(unit({ kind: "cabinet", bottles: [bottle("a", 2, 2)] }));
    const { min, max } = scene.bounds;
    const inside = (box: { min: readonly number[]; max: readonly number[] }) =>
      [0, 1, 2].every((i) => box.min[i]! >= min[i]! - 1e-9 && box.max[i]! <= max[i]! + 1e-9);
    for (const board of scene.boards)
      expect(
        inside({
          min: board.at.map((v, i) => v - board.size[i]! / 2),
          max: board.at.map((v, i) => v + board.size[i]! / 2),
        }),
      ).toBe(true);
    expect(inside(bottleBox(scene.bottles[0]!))).toBe(true);
  });

  it("does not fall over on a place with no rows or columns yet", () => {
    const scene = rackScene(unit({ rows: 0, cols: 0 }));
    expect(scene.rows).toBe(1);
    expect(scene.cols).toBe(1);
    expect(scene.bottles).toEqual([]);
  });
});

describe("the camera", () => {
  const scene = rackScene(
    unit({ rows: 3, cols: 4, bottles: [bottle("a", 1, 1), bottle("b", 2, 3)] }),
  );
  const limits = limitsFor(scene, 0.75);
  const start = startOrbit(limits.fit);

  it("starts where the whole front is in view", () => {
    const corners: [number, number, number][] = [];
    for (const x of [scene.bounds.min[0], scene.bounds.max[0]])
      for (const y of [scene.bounds.min[1], scene.bounds.max[1]])
        corners.push([x, y, rack3d.RACK_DEPTH / 2]);
    for (const c of corners) {
      const p = project(start, c, 300, 400)!;
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(300);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(400);
    }
  });

  it("looks at the middle of the front from straight ahead when not turned", () => {
    const front: Orbit = { azimuth: 0, elevation: 0, distance: 10, target: [0, 0, 0] };
    expect(eyeOf(front)).toEqual([0, 0, 10]);
    expect(project(front, [0, 0, 0], 300, 400)).toEqual({ x: 150, y: 200 });
  });

  it("turns with the finger and stops at the sides", () => {
    const right = turn(start, 60, 0, 300, 400, limits);
    // dragging to the right brings the rack's left side into view: the eye goes round to the left
    expect(right.azimuth).toBeLessThan(start.azimuth);
    const far = turn(start, -3000, 0, 300, 400, limits);
    expect(far.azimuth).toBe(MAX_AZIMUTH);
    const up = turn(start, 0, 4000, 300, 400, limits);
    expect(up.elevation).toBe(limits.elevationMax);
    expect(turn(start, 0, -4000, 300, 400, limits).elevation).toBe(limits.elevationMin);
  });

  it("comes closer as two fingers spread, within limits", () => {
    expect(zoom(start, 2, limits).distance).toBeCloseTo(start.distance / 2);
    expect(zoom(start, 100, limits).distance).toBe(limits.near);
    expect(zoom(start, 0.01, limits).distance).toBe(limits.far);
    expect(limits.near).toBeLessThanOrEqual(limits.fit);
  });

  it("moves with two fingers, as far as the place goes", () => {
    const before = project(start, [0, 0, 0], 300, 400)!;
    const moved = moveBy(start, 60, -40, 400, limits);
    const after = project(moved, [0, 0, 0], 300, 400)!;
    expect(after.x - before.x).toBeCloseTo(60, 0);
    expect(after.y - before.y).toBeCloseTo(-40, 0);
    expect(moveBy(start, -1e6, 0, 400, limits).target[0]).toBe(limits.reach.x);
    expect(moveBy(start, 0, -1e6, 400, limits).target[1]).toBe(-limits.reach.y);
  });

  it("can be tipped up to look down onto the place", () => {
    const above = turn(start, 0, 4000, 300, 400, limits);
    expect(above.elevation).toBeGreaterThan(1);
    expect(eyeOf(above)[1]).toBeGreaterThan(above.distance * 0.85);
  });

  it("keeps a flick turning for a moment and then stops", () => {
    let o = start;
    let spin = spinOf(-800, 0, 300, 400);
    expect(spinning(spin)).toBe(true);
    let frames = 0;
    while (spinning(spin) && frames < 600) {
      ({ orbit: o, spin } = coast(o, spin, 1 / 60, limits));
      frames += 1;
    }
    expect(spin).toEqual(STILL);
    expect(frames).toBeLessThan(120);
    expect(o.azimuth).toBeGreaterThan(start.azimuth);
  });

  it("stops a spin at once at the side", () => {
    const edge = clampOrbit({ ...start, azimuth: MAX_AZIMUTH }, limits);
    const { orbit, spin } = coast(edge, { azimuth: 3, elevation: 0 }, 1 / 60, limits);
    expect(orbit.azimuth).toBe(MAX_AZIMUTH);
    expect(spin).toEqual(STILL);
  });

  it("sends a tap's ray through the point that was tapped", () => {
    const p = project(start, [1, 0.5, 0.2], 300, 400)!;
    const { origin, dir } = rayThrough(start, p.x, p.y, 300, 400);
    // the point lies on the ray
    const to = [1 - origin[0], 0.5 - origin[1], 0.2 - origin[2]];
    const len = Math.hypot(...to);
    to.forEach((v, i) => expect(v / len).toBeCloseTo(dir[i]!, 6));
  });

  it("finds the bottle a tap lands on, and none beside them", () => {
    for (const b of scene.bottles) {
      const neck = project(start, [b.at[0], b.at[1], rack3d.BOTTLE_LENGTH / 2], 300, 400)!;
      expect(pickBottle(scene, start, neck.x, neck.y, 300, 400)?.bottleId).toBe(b.bottleId);
    }
    // an empty spot
    const [x, y] = rack3d.slotPosition(3, 4, 3, 4);
    const empty = project(start, [x, y, rack3d.BOTTLE_LENGTH / 2], 300, 400)!;
    expect(pickBottle(scene, start, empty.x, empty.y, 300, 400)).toBeNull();
    expect(pickBottle(scene, start, 1, 1, 300, 400)).toBeNull();
  });

  it("takes nothing out from behind the furniture", () => {
    // seen from high up, the ray to the lower bottle's neck passes the frame and the shelf above it first
    const high: Orbit = { ...start, elevation: 1.1, distance: limits.fit * 0.7 };
    const a = scene.bottles.find((b) => b.bottleId === "a")!;
    const p = project(high, [a.at[0], a.at[1], -rack3d.BOTTLE_LENGTH / 2 + 0.2], 300, 400)!;
    const { origin, dir } = rayThrough(high, p.x, p.y, 300, 400);
    // the bottle is on that ray...
    expect(hitBox(origin, dir, bottleBox(a))).not.toBeNull();
    // ...but a board is in front of it, so the tap takes nothing
    expect(hitAt(scene, high, p.x, p.y, 300, 400)).toBeNull();
  });

  it("says how large a spot looks on the screen", () => {
    const near = spotOnScreen(5, 400);
    expect(spotOnScreen(10, 400)).toBeCloseTo(near / 2);
    expect(spotOnScreen(5, 800)).toBeCloseTo(near * 2);
  });

  it("takes a bottle out when its spot is large enough to tap", () => {
    const b = scene.bottles[0]!;
    const neck = project(start, [b.at[0], b.at[1], rack3d.BOTTLE_LENGTH / 2], 300, 400)!;
    const tapped = tapAt(scene, start, neck.x, neck.y, 300, 400, limits);
    expect(tapped).toEqual({ take: b });
  });

  it("brings a big rack closer first when its spots are too small to tap surely", () => {
    const big = rackScene(
      unit({ rows: 30, cols: 30, bottles: [bottle("x", 12, 20), bottle("y", 13, 20)] }),
    );
    const l = limitsFor(big, 0.75);
    const whole = startOrbit(l.fit);
    const x = big.bottles[0]!;
    const neck = project(whole, [x.at[0], x.at[1], rack3d.BOTTLE_LENGTH / 2], 300, 400)!;
    const first = tapAt(big, whole, neck.x, neck.y, 300, 400, l);
    expect(first && "closer" in first).toBe(true);
    if (!first || !("closer" in first)) return;
    // closer, and that bottle in the middle
    expect(first.closer.distance).toBeLessThan(whole.distance);
    expect(first.closer.target[0]).toBeCloseTo(x.at[0]);
    expect(first.closer.target[1]).toBeCloseTo(x.at[1]);
    const again = project(first.closer, [x.at[0], x.at[1], rack3d.BOTTLE_LENGTH / 2], 300, 400)!;
    const second = tapAt(big, first.closer, again.x, again.y, 300, 400, l);
    expect(second).toEqual({ take: x });
  });

  it("opens close to the one bottle that is looked for when its spot is too small in the whole place", () => {
    const big = rackScene(unit({ rows: 30, cols: 30, bottles: [bottle("x", 12, 20)] }));
    const l = limitsFor(big, 0.75);
    const x = big.bottles[0]!;
    const near = orbitFor(x, startOrbit(l.fit), 460, l);
    expect(near.distance).toBeLessThan(l.fit);
    expect(near.target[0]).toBeCloseTo(x.at[0]);
    expect(near.target[1]).toBeCloseTo(x.at[1]);
    // a small rack is seen whole: the ring is found at a glance
    const small = rackScene(unit({ rows: 2, cols: 3, bottles: [bottle("x", 1, 2)] }));
    const s = limitsFor(small, 0.75);
    const rest = startOrbit(s.fit);
    expect(orbitFor(small.bottles[0]!, rest, 460, s)).toBe(rest);
  });

  it("takes the bottle out all the same when the camera cannot come closer", () => {
    const big = rackScene(unit({ rows: 30, cols: 30, bottles: [bottle("x", 12, 20)] }));
    const l = limitsFor(big, 0.75);
    // a view far smaller than any phone's: even at the nearest the spot stays small
    const x = big.bottles[0]!;
    const close: Orbit = { ...startOrbit(l.fit), distance: l.near, target: [x.at[0], x.at[1], 0] };
    const p = project(close, [x.at[0], x.at[1], rack3d.BOTTLE_LENGTH / 2], 30, 40)!;
    expect(spotOnScreen(l.near, 40)).toBeLessThan(MIN_SPOT);
    expect(tapAt(big, close, p.x, p.y, 30, 40, l)).toEqual({ take: x });
  });

  it("tests a ray against a box", () => {
    const box = { min: [-1, -1, -1] as const, max: [1, 1, 1] as const };
    expect(hitBox([0, 0, 5], [0, 0, -1], box)).toBeCloseTo(4);
    expect(hitBox([0, 0, 5], [0, 0, 1], box)).toBeNull();
    expect(hitBox([3, 0, 5], [0, 0, -1], box)).toBeNull();
    expect(hitBox([0, 0, 0], [1, 0, 0], box)).toBe(0);
  });
});

describe("drawing only while something moves", () => {
  const harness = (moves: number) => {
    const queue = new Map<number, (now: number) => void>();
    let next = 1;
    let steps = 0;
    let draws = 0;
    const loop = createDrawLoop({
      requestFrame: (cb) => {
        queue.set(next, cb);
        return next++;
      },
      cancelFrame: (h) => queue.delete(h),
      step: () => {
        steps += 1;
        return steps < moves;
      },
      draw: () => {
        draws += 1;
      },
      onError: () => {},
    });
    let now = 0;
    const tick = () => {
      now += 16;
      const due = [...queue.entries()];
      queue.clear();
      for (const [, cb] of due) cb(now);
    };
    return { loop, tick, waiting: () => queue.size, draws: () => draws, steps: () => steps };
  };

  it("draws nothing until asked, then one frame for many requests", () => {
    const h = harness(1);
    expect(h.waiting()).toBe(0);
    h.loop.invalidate();
    h.loop.invalidate();
    h.loop.invalidate();
    expect(h.waiting()).toBe(1);
    h.tick();
    expect(h.draws()).toBe(1);
    expect(h.waiting()).toBe(0);
    expect(h.loop.running).toBe(false);
  });

  it("keeps drawing while something moves, then stops completely", () => {
    const h = harness(5);
    h.loop.invalidate();
    for (let i = 0; i < 20; i += 1) h.tick();
    expect(h.draws()).toBe(5);
    expect(h.waiting()).toBe(0);
  });

  it("stops at once when paused and draws one frame when resumed", () => {
    const h = harness(1000);
    h.loop.invalidate();
    h.tick();
    h.loop.pause();
    expect(h.waiting()).toBe(0);
    h.loop.invalidate();
    expect(h.waiting()).toBe(0);
    h.loop.resume();
    expect(h.waiting()).toBe(1);
    h.loop.stop();
    expect(h.waiting()).toBe(0);
    h.loop.resume();
    h.loop.invalidate();
    expect(h.waiting()).toBe(0);
  });

  it("stops for good and says so once when a frame throws", () => {
    const errors: unknown[] = [];
    let cb: ((now: number) => void) | null = null;
    let asked = 0;
    const loop = createDrawLoop({
      requestFrame: (f) => {
        asked += 1;
        cb = f;
        return asked;
      },
      cancelFrame: () => {},
      step: () => true,
      draw: () => {
        throw new Error("context lost");
      },
      onError: (e) => errors.push(e),
    });
    loop.invalidate();
    expect(() => cb!(16)).not.toThrow();
    expect(errors).toHaveLength(1);
    expect(loop.running).toBe(false);
    loop.invalidate();
    loop.resume();
    expect(asked).toBe(1);
  });

  it("always lets the screen fall back when it gives up, even when freeing the GPU throws", () => {
    const done: string[] = [];
    giveUp({
      stop: () => done.push("stop"),
      dispose: () => {
        throw new Error("context lost");
      },
      report: () => done.push("report"),
    });
    giveUp({
      stop: () => {
        throw new Error("gone");
      },
      dispose: () => done.push("dispose"),
      report: () => done.push("report"),
    });
    expect(done).toEqual(["stop", "report", "dispose", "report"]);
  });

  it("never moves things on by more than a short step after a gap", () => {
    const dts: number[] = [];
    let cb: ((now: number) => void) | null = null;
    const loop = createDrawLoop({
      requestFrame: (f) => {
        cb = f;
        return 1;
      },
      cancelFrame: () => {},
      step: (dt) => {
        dts.push(dt);
        return dts.length < 3;
      },
      draw: () => {},
      onError: () => {},
    });
    loop.invalidate();
    cb!(1000);
    cb!(5000);
    cb!(5010);
    expect(dts).toEqual([0, MAX_STEP, 0.01]);
  });
});

describe("the camera swinging in", () => {
  it("ease from start to end", () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
    expect(easeOut(2)).toBe(1);
  });

  it("swing the camera in and finish exactly where it should be", () => {
    let t = tween<Orbit>(
      { azimuth: 0, elevation: 0, distance: 12, target: [0, 0, 0] },
      { azimuth: 0.22, elevation: 0.11, distance: 10, target: [0, 0, 0] },
      0.7,
    );
    let done = false;
    let frames = 0;
    while (!done) {
      ({ tween: t, done } = advance(t, 1 / 60));
      frames += 1;
    }
    expect(frames).toBeGreaterThanOrEqual(42);
    expect(frames).toBeLessThanOrEqual(43);
    expect(orbitAt(t)).toEqual({ azimuth: 0.22, elevation: 0.11, distance: 10, target: [0, 0, 0] });
  });
});

describe("a bottle taken out of the rack", () => {
  const scene = rackScene(unit({ rows: 3, cols: 4, bottles: [bottle("a", 2, 3)] }));
  const limits = limitsFor(scene, 0.85);
  const orbit = startOrbit(limits.fit);
  const W = 360;
  const H = 460;
  const display = displayOf(orbit, W, H, 300);
  const home = scene.bottles[0]!.at;
  const run = (s: Showcase, seconds: number) => {
    let next: Showcase | null = s;
    let frames = 0;
    let moving = true;
    while (next && moving && frames < seconds * 60) {
      ({ showcase: next, moving } = stepShowcase(next, 1 / 60));
      frames += 1;
    }
    return { showcase: next, frames, moving };
  };

  it("starts lying in its spot and ends standing on display, in the web's time", () => {
    const start = takeOut("a", false);
    expect(poseOf(home, start, display)).toEqual({ at: home, scale: 1, rise: 0, turn: 0 });
    const out = run(start, 5);
    expect(out.showcase?.progress).toBe(1);
    expect(out.moving).toBe(false);
    expect(out.frames).toBeGreaterThanOrEqual(Math.floor(SHOWCASE_SECONDS.out * 60));
    expect(out.frames).toBeLessThanOrEqual(Math.ceil(SHOWCASE_SECONDS.out * 60) + 1);
    const pose = poseOf(home, out.showcase!, display);
    expect(pose.rise).toBe(1);
    pose.at.forEach((v, i) => expect(v).toBeCloseTo(display.at[i]!, 9));
    expect(pose.scale).toBeCloseTo(display.scale, 9);
  });

  it("slides out along its own length before it stands up", () => {
    const early = poseOf(home, { ...takeOut("a", false), progress: 0.25 }, display);
    expect(early.rise).toBe(0);
    expect(early.at[2]).toBeGreaterThan(home[2]);
    expect(early.at[0]).toBeCloseTo(home[0], 1);
  });

  it("goes home the same way and is then drawn with the others again", () => {
    const shown = run(takeOut("a", false), 5).showcase!;
    const back = run(putBack(shown, false), 5);
    expect(back.showcase).toBeNull();
    expect(back.frames).toBeLessThanOrEqual(Math.ceil(SHOWCASE_SECONDS.home * 60) + 1);
  });

  it("does not travel under Reduce Motion: on display at once, home at once", () => {
    const shown = takeOut("a", true);
    expect(shown.progress).toBe(1);
    expect(stepShowcase(shown, 1 / 60).moving).toBe(false);
    expect(putBack(shown, true).progress).toBe(0);
    expect(stepShowcase(putBack(shown, true), 0).showcase).toBeNull();
    expect(flickSpin(2000, W, true)).toBe(0);
  });

  it("turns under the finger, spins on after a flick and comes to rest", () => {
    expect(turnedBy(0, W, W)).toBeCloseTo(Math.PI * 2);
    expect(turnedBy(1, -W / 4, W)).toBeCloseTo(1 - Math.PI / 2);
    const flicked = { ...takeOut("a", true), spin: flickSpin(900, W, false) };
    expect(flicked.spin).toBeGreaterThan(0);
    const after = run(flicked, 10);
    expect(after.moving).toBe(false);
    expect(after.showcase?.spin).toBe(0);
    expect(after.showcase!.turn).toBeGreaterThan(1);
    expect(Math.abs(flickSpin(1e6, W, false))).toBeLessThanOrEqual(14);
  });

  it("can be turned once it stands, not while it is still in the rack", () => {
    expect(onDisplay(takeOut("a", false))).toBe(false);
    expect(onDisplay(takeOut("a", true))).toBe(true);
    expect(onDisplay(putBack(takeOut("a", true), false))).toBe(false);
  });

  it("stands in the middle of the part above the card, upright, and fits it", () => {
    const centre = project(orbit, display.at, W, H)!;
    expect(centre.x).toBeCloseTo(W / 2, 6);
    expect(centre.y).toBeCloseTo(display.screen.y, 6);
    expect(display.screen.y).toBeCloseTo((12 + 288) / 2, 6);
    // its length on the screen is the box's height, and the box stays above the card
    expect(display.screen.y + display.screen.height / 2).toBeLessThanOrEqual(288);
    expect(display.screen.y - display.screen.height / 2).toBeGreaterThanOrEqual(12);
    // and it is in front of the rack
    expect(display.at[2]).toBeGreaterThan(rack3d.RACK_DEPTH / 2);
  });

  it("has the same size on the screen for a small and a big rack", () => {
    const big = rackScene(unit({ rows: 30, cols: 30 }));
    const far = startOrbit(limitsFor(big, 0.85).fit);
    const there = displayOf(far, W, H, 300);
    const size = (o: typeof orbit, d: typeof display) => {
      const top = project(
        o,
        [d.at[0], d.at[1] + (d.scale * rack3d.BOTTLE_LENGTH) / 2, d.at[2]],
        W,
        H,
      )!;
      const bottom = project(
        o,
        [d.at[0], d.at[1] - (d.scale * rack3d.BOTTLE_LENGTH) / 2, d.at[2]],
        W,
        H,
      )!;
      return bottom.y - top.y;
    };
    expect(size(far, there)).toBeCloseTo(size(orbit, display), 0);
  });
});

describe("a finger on the view", () => {
  it("holds the page from the first gesture until the last is over", () => {
    const t = createTouches();
    expect(t.begin("turn")).toBe(true);
    expect(t.begin("pinch")).toBeNull();
    expect(t.end("pinch")).toBeNull();
    expect(t.touching).toBe(true);
    expect(t.end("turn")).toBe(false);
  });

  it("changes nothing for a gesture that ends twice or never began", () => {
    const t = createTouches();
    expect(t.end("move")).toBeNull();
    expect(t.begin("turn")).toBe(true);
    expect(t.end("turn")).toBe(false);
    expect(t.end("turn")).toBeNull();
  });

  it("lets the page go when the view goes away mid-gesture", () => {
    const t = createTouches();
    t.begin("turn");
    t.begin("move");
    expect(t.clear()).toBe(false);
    expect(t.clear()).toBeNull();
    expect(t.touching).toBe(false);
  });
});

describe("the 3D view on the page", () => {
  it("draws with the screen's pixels up to two per point", () => {
    expect(glBox(300, 460, 2)).toEqual({ width: 300, height: 460, left: 0, top: 0, scale: 1 });
    expect(glBox(300, 460, 1)).toMatchObject({ width: 300, scale: 1 });
  });

  it("on a 3× screen draws a smaller view enlarged to fill the frame", () => {
    const fit = glBox(300, 460, 3);
    expect(fit.scale).toBeCloseTo(3 / MAX_PIXEL_RATIO);
    expect(fit.width * fit.scale).toBeCloseTo(300);
    expect(fit.height * fit.scale).toBeCloseTo(460);
    // enlarged about its middle, it covers the frame exactly
    expect(fit.left + fit.width / 2).toBeCloseTo(150);
    expect(fit.top + fit.height / 2).toBeCloseTo(230);
    // its pixels: two per point of the frame
    expect(fit.width * 3).toBeCloseTo(300 * MAX_PIXEL_RATIO);
  });

  it("smooths edges less on a big place", () => {
    expect(msaaFor("full")).toBe(4);
    expect(msaaFor("light")).toBe(2);
  });

  it("scrolls the card into view, no further than needed", () => {
    // in view already
    expect(cardScroll(500, 300, 100, 800)).toBeNull();
    // below the screen: just far enough to show all of it
    expect(cardScroll(600, 300, 0, 800)).toBe(600 + 300 + CARD_MARGIN - 800);
    // taller than the screen: its top stays in view
    expect(cardScroll(600, 1000, 0, 800)).toBe(600 - CARD_MARGIN);
    // scrolled past it: back up to it
    expect(cardScroll(100, 200, 400, 800)).toBe(100 - CARD_MARGIN);
  });
});

describe("a wine cooler built on the website, in 3D", () => {
  const cooler = {
    template: "cooler_dual" as const,
    builtIn: false,
    tone: "#a4a8ad",
    door: "glass" as const,
    light: "cool" as const,
    zones: [
      { number: 1, fromRow: 1, toRow: 2, purpose: "serving" as const, targetTempC: 8 },
      { number: 2, fromRow: 3, toRow: 5, purpose: "storage" as const, targetTempC: 12 },
    ],
  };
  const place = unit({
    kind: "fridge",
    rows: 5,
    cols: 4,
    bottles: [bottle("a", 2, 1), bottle("b", 3, 4)],
  });

  it("has its body, head and foot, a glass door with a handle, displays and a light per zone", () => {
    const scene = rackScene(place, cooler);
    const count = (m: Board["material"]) => scene.boards.filter((b) => b.material === m).length;
    expect(count("glass")).toBe(1);
    // the head's display and the bar's
    expect(count("display")).toBe(2);
    // under the top and under the bar between the two zones
    expect(count("glow")).toBe(2);
    expect(scene.shell).toEqual({ tone: "#a4a8ad", light: "cool" });
    // the bottles lie where they always lie: the bar replaces a shelf, it moves no spot
    const plain = rackScene(place);
    expect(scene.bottles.map((b) => b.at)).toEqual(plain.bottles.map((b) => b.at));
    // the head and the foot make it taller than the plain fridge
    expect(scene.bounds.max[1]).toBeGreaterThan(plain.bounds.max[1]);
    expect(scene.bounds.min[1]).toBeLessThan(plain.bounds.min[1]);
    // the pane is in front of every bottle's neck
    const door = scene.boards.find((b) => b.material === "glass")!;
    expect(door.at[2] - door.size[2] / 2).toBeGreaterThan(rack3d.BOTTLE_LENGTH / 2);
  });

  it("each display says what its zone is set to, and nothing when that is not known", () => {
    const [first, second] = cooler.zones;
    const boards = (one: number | null, two: number | null) =>
      rackScene(place, {
        ...cooler,
        zones: [
          { ...first!, targetTempC: one },
          { ...second!, targetTempC: two },
        ],
      }).boards;
    const plates = boards(8, 12.5).filter((b) => b.material === "display");
    // the head's is the upper zone's, the bar's the one below it
    const on = (all: Board[], plate: Board) =>
      all.filter(
        (b) => b.material === "digit" && Math.abs(b.at[1] - plate.at[1]) < plate.size[1] / 2,
      );
    const [head, bar] = [...plates].sort((a, b) => b.at[1] - a.at[1]);
    // within the head and within the bar: neither stands before a bottle
    const behind = (plate: Board) =>
      boards(8, 12.5).find(
        (b) => b.material === "frame" && b.at[0] === 0 && b.at[1] === plate.at[1] && b.size[0] > 1,
      )!;
    for (const plate of [head!, bar!]) expect(plate.size[1]).toBeLessThan(behind(plate).size[1]);
    // strokes: 8 has seven, ° four; 1 two, 2 five, the point one, 5 five, ° four
    expect(on(boards(8, 12.5), head!)).toHaveLength(7 + 4);
    expect(on(boards(8, 12.5), bar!)).toHaveLength(2 + 5 + 1 + 5 + 4);
    expect(on(boards(null, 12.5), head!)).toEqual([]);
    expect(on(boards(8, null), bar!)).toEqual([]);
    expect(boards(null, null).filter((b) => b.material === "display")).toHaveLength(2);
    // on the plate, just before it, and behind the glass of the door
    const all = boards(8, 12.5);
    const glass = all.find((b) => b.material === "glass")!;
    for (const plate of [head!, bar!])
      for (const b of on(all, plate)) {
        expect(Math.abs(b.at[0] - plate.at[0]) + b.size[0] / 2).toBeLessThan(plate.size[0] / 2);
        expect(Math.abs(b.at[1] - plate.at[1]) + b.size[1] / 2).toBeLessThan(plate.size[1] / 2);
        expect(b.at[2] + b.size[2] / 2).toBeGreaterThan(plate.at[2] + plate.size[2] / 2);
        expect(b.at[2] + b.size[2] / 2).toBeLessThan(glass.at[2]);
      }
    expect([12, 12.5, 7.24, null, Number.NaN].map(displayText)).toEqual([
      "12°",
      "12.5°",
      "7°",
      null,
      null,
    ]);
  });

  it("built in, stands under a stone worktop; unlit and with a solid door, it has neither light nor pane, and the door stands open", () => {
    const scene = rackScene(place, {
      ...cooler,
      builtIn: true,
      light: "none",
      door: "solid",
      zones: [],
    });
    const count = (m: Board["material"]) => scene.boards.filter((b) => b.material === m).length;
    expect(count("stone")).toBe(1);
    expect(count("glow")).toBe(0);
    expect(count("glass")).toBe(0);
    expect(count("display")).toBe(1);
    // the solid door folded back against its hinge side: beside every bottle, never in front of the place
    const leaf = scene.boards.find((b) => b.door && b.material === "frame")!;
    expect(leaf.at[0] + leaf.size[0] / 2).toBeLessThan(
      Math.min(...scene.bottles.map((b) => b.at[0])),
    );
    expect(leaf.at[2] + leaf.size[2] / 2).toBeLessThanOrEqual(rack3d.RACK_DEPTH / 2);
  });

  it("an open solid door never comes near the camera, however wide the cooler and wherever the camera goes", () => {
    // how far a point is from a box (0 inside it)
    const away = (p: readonly number[], b: Board) =>
      Math.hypot(...[0, 1, 2].map((i) => Math.max(0, Math.abs(p[i]! - b.at[i]!) - b.size[i]! / 2)));
    // how much nearer the camera the leaf ever is than the cooler's own body: only its thickness beside the wall
    let worst = -Infinity;
    for (const [rows, cols] of [
      [5, 4],
      [8, 12],
      [20, 12],
      [2, 1],
    ] as const) {
      const scene = rackScene(unit({ kind: "fridge", rows, cols }), {
        ...cooler,
        door: "solid",
        builtIn: false,
      });
      const leaves = scene.boards.filter((b) => b.door);
      const body = scene.boards.filter((b) => !b.door);
      for (const aspect of [0.5, 0.75, 1.4]) {
        const limits = limitsFor(scene, aspect);
        for (let a = -1; a <= 1; a += 0.1)
          for (let e = 0; e <= 1; e += 0.1)
            for (const distance of [limits.near, (limits.near + limits.fit) / 2, limits.far])
              for (const tx of [-limits.reach.x, 0, limits.reach.x])
                for (const ty of [-limits.reach.y, 0, limits.reach.y]) {
                  const eye = eyeOf({
                    azimuth: a * MAX_AZIMUTH,
                    elevation: MIN_ELEVATION + e * (MAX_ELEVATION - MIN_ELEVATION),
                    distance,
                    target: [tx, ty, 0],
                  });
                  const toLeaf = Math.min(...leaves.map((b) => away(eye, b)));
                  const toBody = Math.min(...body.map((b) => away(eye, b)));
                  // the leaf lies 0.06 beside the side wall and is 0.1 thick: never nearer than that
                  worst = Math.max(worst, toBody - toLeaf);
                }
      }
    }
    // at every turn, height, distance and pan the camera allows, the open door is never in its way more than the
    // cooler itself (swung out to 90 degrees instead, as before, it came up to 12 units nearer than the cooler)
    expect(worst).toBeLessThanOrEqual(0.17);
  });

  it("a bottle lies on the same spot with and without a cooler, and a tap through its door finds it", () => {
    const full = unit({
      kind: "fridge",
      rows: 5,
      cols: 4,
      bottles: [bottle("a", 1, 1), bottle("b", 2, 3), bottle("c", 3, 4), bottle("d", 5, 2)],
    });
    const plain = rackScene(full);
    const at = (scene: ReturnType<typeof rackScene>) =>
      scene.bottles.map((b) => [b.bottleId, b.row, b.col, b.at]);
    for (const door of ["glass", "solid", "none"] as const)
      for (const builtIn of [false, true]) {
        const shape = { ...cooler, door, builtIn };
        const scene = rackScene(full, shape);
        // the same spot, at exactly the same point, as without a cooler
        expect(at(scene)).toEqual(at(plain));
        const limits = limitsFor(scene, 0.75);
        const start = startOrbit(limits.fit);
        for (const b of scene.bottles) {
          const neck = project(start, [b.at[0], b.at[1], rack3d.BOTTLE_LENGTH / 2], 300, 400)!;
          expect(pickBottle(scene, start, neck.x, neck.y, 300, 400)?.bottleId).toBe(b.bottleId);
        }
      }
  });

  it("in Racks, each bottle's press area is its own spot, clear of the head, the zone bar and the foot", () => {
    const shapes = [null, cooler, { ...cooler, zones: [] }, { ...cooler, builtIn: true }];
    for (const shape of shapes) {
      const layout = frontLayout("fridge", 5, 4, 311, shape);
      const area = (row: number, col: number) => {
        const c = spotCentre(layout, row, col);
        // the press area: the spot, and half the gap round it (floor-plan.tsx, hitSlop)
        const r = layout.size / 2 + layout.gap / 2;
        return { x0: c.x - r, x1: c.x + r, y0: c.y - r, y1: c.y + r, c };
      };
      const all = [];
      for (let row = 1; row <= 5; row += 1)
        for (let col = 1; col <= 4; col += 1) all.push({ row, col, ...area(row, col) });
      for (const a of all) {
        // every other spot's area leaves this spot's middle to it
        const owners = all.filter(
          (o) => a.c.x > o.x0 && a.c.x < o.x1 && a.c.y > o.y0 && a.c.y < o.y1,
        );
        expect(owners.map((o) => [o.row, o.col])).toEqual([[a.row, a.col]]);
        expect(a.c.y - layout.size / 2).toBeGreaterThan(layout.top);
        expect(a.c.y + layout.size / 2).toBeLessThan(layout.height - layout.foot);
      }
      // the shelves on either side of a zone bar keep the whole bar between their spots
      for (const after of layout.barsAfter) {
        const over = spotCentre(layout, after, 1).y + layout.size / 2;
        const under = spotCentre(layout, after + 1, 1).y - layout.size / 2;
        expect(under - over).toBeGreaterThanOrEqual(layout.bar + layout.board);
      }
    }
  });

  it("is the place as its kind without a cooler", () => {
    expect(rackScene(place).shell).toBeNull();
    expect(boardsOf("fridge", 5, 4).some((b) => b.material === "glass")).toBe(false);
  });
});
