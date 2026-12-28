import { describe, expect, it } from "vitest";
import { atRest, levelFor, MAX_TILT, rollOf, STILL, step, type Slosh } from "./slosh";

/** Runs the spring for `seconds` in frames of `dt`, and gives every angle on the way. */
function run(from: Slosh, target: number, seconds: number, dt = 1 / 60) {
  const angles: number[] = [];
  let state = from;
  for (let t = 0; t < seconds; t += dt) {
    state = step(state, target, dt);
    angles.push(state.angle);
  }
  return { state, angles };
}

describe("the phone's roll", () => {
  it("is nothing held upright, and positive turned clockwise", () => {
    // gravity in g as iOS gives it: upright, it points down the screen
    expect(rollOf(0, -1)).toBeCloseTo(0);
    const turned = (20 * Math.PI) / 180;
    expect(rollOf(Math.sin(turned), -Math.cos(turned))).toBeCloseTo(turned);
    expect(rollOf(-Math.sin(turned), -Math.cos(turned))).toBeCloseTo(-turned);
  });

  it("is not known when the phone lies flat", () => {
    expect(rollOf(0.05, -0.1)).toBeNull();
    expect(levelFor(null)).toBe(0);
  });

  it("turns the surface back by as much, within reason", () => {
    expect(levelFor(0.2)).toBeCloseTo(-0.2);
    expect(levelFor(-0.2)).toBeCloseTo(0.2);
    expect(levelFor(Math.PI / 2)).toBe(-MAX_TILT);
    expect(levelFor(-Math.PI / 2)).toBe(MAX_TILT);
  });
});

describe("the wine's surface", () => {
  it("follows the tilt with a little weight: it lags, overshoots once, and comes to rest", () => {
    const target = 0.3;
    const { state, angles } = run(STILL, target, 2.5);
    // it lags: after one frame it has hardly moved
    expect(angles[0]!).toBeLessThan(target * 0.1);
    // it overshoots, but not by much
    const most = Math.max(...angles);
    expect(most).toBeGreaterThan(target);
    expect(most).toBeLessThan(target * 1.35);
    // once, not back and forth: after the overshoot it swings back by no more than can be seen (under a degree)
    const peak = angles.indexOf(most);
    const back = Math.min(...angles.slice(peak));
    expect(target - back).toBeLessThan((1 * Math.PI) / 180);
    expect(atRest(state, target)).toBe(true);
  });

  it("is at rest when nothing moves, and stays there: no frames are needed", () => {
    expect(atRest(STILL, 0)).toBe(true);
    expect(step(STILL, 0, 1 / 60)).toEqual(STILL);
  });

  it("does not fly off after a long frame", () => {
    const after = step(STILL, MAX_TILT, 5);
    expect(Math.abs(after.angle)).toBeLessThanOrEqual(MAX_TILT * 1.2);
    const { state } = run(STILL, MAX_TILT, 3, 0.25);
    expect(Math.abs(state.angle - MAX_TILT)).toBeLessThan(0.05);
  });

  it("settles a push from the pour", () => {
    const { state } = run({ angle: 0, speed: 0.8 }, 0, 2);
    expect(atRest(state, 0)).toBe(true);
  });
});
