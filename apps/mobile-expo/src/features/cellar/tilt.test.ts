import { describe, expect, it } from "vitest";
import {
  drawnGlass,
  drawnWidth,
  Grip,
  pictureGlass,
  reachOf,
  sheenOf,
  SWING_FASTEST,
  TILT_MAX,
  tiltOf,
} from "./tilt";

describe("tiltOf", () => {
  it("is zero at rest, follows the finger's side and never passes TILT_MAX", () => {
    expect(tiltOf(0)).toBe(0);
    expect(tiltOf(40)).toBeGreaterThan(0);
    expect(tiltOf(-40)).toBeLessThan(0);
    expect(tiltOf(-40)).toBeCloseTo(-tiltOf(40), 10);
    for (const dx of [100, 300, 1000, 10000]) {
      expect(Math.abs(tiltOf(dx))).toBeLessThanOrEqual(TILT_MAX);
      expect(Math.abs(tiltOf(-dx))).toBeLessThanOrEqual(TILT_MAX);
    }
  });

  it("turns about 25 degrees for a drag across the bottle, softer the further it goes", () => {
    expect(tiltOf(200)).toBeGreaterThan(20);
    const near = tiltOf(40) - tiltOf(0);
    const far = tiltOf(240) - tiltOf(200);
    expect(far).toBeLessThan(near);
  });

  it("reachOf undoes tiltOf, also near the end", () => {
    for (const angle of [-20, -5, 0, 7, 18]) expect(tiltOf(reachOf(angle))).toBeCloseTo(angle, 6);
    expect(Number.isFinite(reachOf(TILT_MAX))).toBe(true);
    expect(Number.isFinite(reachOf(-TILT_MAX * 2))).toBe(true);
  });
});

describe("Grip", () => {
  it("starts from the bottle at rest without a jump, whatever the finger had moved to take it", () => {
    const grip = new Grip();
    grip.start(0, 12);
    expect(grip.at(12)).toBe(0);
    expect(grip.at(52)).toBeCloseTo(tiltOf(40), 10);
  });

  it("caught mid-swing, follows on from the angle it had", () => {
    const grip = new Grip();
    grip.start(15, -12);
    expect(grip.at(-12)).toBeCloseTo(15, 6);
    expect(grip.at(-52)).toBeLessThan(15);
    expect(grip.at(28)).toBeGreaterThan(15);
  });

  it("swings back with the finger's speed, slower near the end, never faster than SWING_FASTEST", () => {
    const grip = new Grip();
    grip.start(0, 0);
    expect(grip.release(0, 0)).toBe(0);
    expect(grip.release(0, 500)).toBeGreaterThan(0);
    expect(grip.release(0, -500)).toBeLessThan(0);
    expect(grip.release(300, 500)).toBeLessThan(grip.release(0, 500));
    expect(grip.release(0, 1e6)).toBe(SWING_FASTEST);
    expect(grip.release(0, -1e6)).toBe(-SWING_FASTEST);
  });
});

describe("where the light glides", () => {
  it("keeps to the straight body of each drawn bottle, inside its walls", () => {
    for (const type of ["red", "white", "sparkling", "rose"] as const) {
      const glass = drawnGlass(type, 320);
      expect(glass.left).toBeGreaterThan(14);
      expect(glass.left + glass.width).toBeLessThan(drawnWidth(320) - 14);
      expect(glass.top).toBeGreaterThanOrEqual(140);
      expect(glass.top + glass.height).toBeLessThanOrEqual(300);
      expect(glass.height).toBeGreaterThan(100);
    }
  });

  it("scales with the bottle's height", () => {
    const big = drawnGlass("red", 320);
    const small = drawnGlass("red", 160);
    expect(small.width).toBeCloseTo(big.width / 2, 6);
    expect(small.top).toBeCloseTo(big.top / 2, 6);
  });

  it("on a bottle picture, stays in the middle of its body, centred in the box", () => {
    const glass = pictureGlass(192, 90, 280);
    expect(glass.left).toBeGreaterThan((192 - 90) / 2);
    expect(glass.left + glass.width).toBeLessThan((192 + 90) / 2);
    expect(glass.top).toBeGreaterThan(280 * 0.4);
    expect(glass.top + glass.height).toBeLessThan(280);
    // a picture wider than its box keeps to the box
    expect(pictureGlass(100, 300, 280).width).toBeCloseTo(52, 6);
  });

  it("is gone at rest and slides the other way to the turn", () => {
    const sheen = sheenOf(drawnGlass("red", 280));
    const rest = sheen.fadeAngles.indexOf(0);
    expect(sheen.opacity[rest]).toBe(0);
    expect(sheen.opacity[0]).toBeGreaterThan(0.3);
    expect(sheen.opacity[sheen.opacity.length - 1]).toBeGreaterThan(0.3);
    // turned one way (negative), the light stands on the far right; the other way, on the left
    expect(sheen.travel[0]).toBeGreaterThan(sheen.travel[1]!);
    expect(sheen.travel[2]).toBeLessThan(sheen.travel[1]!);
    expect(sheen.angles).toEqual([-TILT_MAX, 0, TILT_MAX]);
  });
});
