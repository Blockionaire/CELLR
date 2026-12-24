import { describe, expect, it } from "vitest";
import {
  drawnGlass,
  drawnWidth,
  Grip,
  pictureBody,
  pictureBox,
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
    grip.catch(12);
    grip.caught(0);
    expect(grip.at(12)).toBe(0);
    expect(grip.at(52)).toBeCloseTo(tiltOf(40), 10);
  });

  it("caught mid-swing, follows on from the angle it had", () => {
    const grip = new Grip();
    grip.catch(-12);
    grip.caught(15);
    expect(grip.at(-12)).toBeCloseTo(15, 6);
    expect(grip.at(-52)).toBeLessThan(15);
    expect(grip.at(28)).toBeGreaterThan(15);
  });

  it("leaves a caught bottle where it is until its angle is known, then follows on from the finger as it is then", () => {
    const grip = new Grip();
    grip.catch(-12);
    // the finger moves on before the native side has said where the swinging bottle stands: nothing is set
    expect(grip.at(-20)).toBeNull();
    expect(grip.at(-30)).toBeNull();
    expect(grip.release(-30, 800)).toBe(0);
    grip.caught(18);
    // from the finger where it is now, so no jump either way
    expect(grip.at(-30)).toBeCloseTo(18, 6);
    expect(grip.at(-40)).toBeLessThan(18);
  });

  it("swings back with the finger's speed, slower near the end, never faster than SWING_FASTEST", () => {
    const grip = new Grip();
    grip.catch(0);
    grip.caught(0);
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

  it("on a bottle picture, keeps to the picture as it is fitted in the box, tall, square or wide", () => {
    // a tall bottle picture: as high as the box, centred across it
    const tall = pictureBox(192, 280, 0.32);
    expect(tall).toMatchObject({ top: 0, height: 280 });
    expect(tall.width).toBeCloseTo(280 * 0.32, 6);
    expect(tall.left).toBeCloseTo((192 - 280 * 0.32) / 2, 6);
    // a square one: as wide as the box, centred up and down, never past the picture
    const square = pictureBox(192, 280, 1);
    expect(square).toMatchObject({ left: 0, width: 192, height: 192 });
    expect(square.top).toBeCloseTo(44, 6);
    // a wide one: lower still
    const wide = pictureBox(192, 280, 2);
    expect(wide.height).toBeCloseTo(96, 6);
    expect(wide.top + wide.height).toBeLessThanOrEqual(280);
  });

  it("on a bottle picture, shades only the body, never the page beside a cut-out's neck, and stays in the picture", () => {
    const within = (inner: ReturnType<typeof pictureBox>, outer: ReturnType<typeof pictureBox>) => {
      expect(inner.left).toBeGreaterThanOrEqual(outer.left);
      expect(inner.top).toBeGreaterThanOrEqual(outer.top);
      expect(inner.left + inner.width).toBeLessThanOrEqual(outer.left + outer.width + 1e-9);
      expect(inner.top + inner.height).toBeLessThanOrEqual(outer.top + outer.height + 1e-9);
    };
    // a tall cut-out: the middle of the body, below the shoulders (44% down) and above the base (90%)
    const tall = pictureBox(192, 280, 0.32);
    const body = pictureBody(192, 280, 0.32);
    within(body, tall);
    expect(body.top).toBeCloseTo(280 * 0.44, 6);
    expect(body.top + body.height).toBeCloseTo(280 * 0.9, 6);
    expect(body.left).toBeCloseTo(tall.left + tall.width * 0.24, 6);
    expect(body.width).toBeCloseTo(tall.width * 0.52, 6);
    // the neck's side: nothing in the top part of the picture, nor at its edges
    expect(body.top).toBeGreaterThan(tall.height * 0.4);
    expect(body.left).toBeGreaterThan(tall.left);
    // a wide picture: inside it, not in the empty box above or below
    const wide = pictureBox(192, 280, 2);
    const wideBody = pictureBody(192, 280, 2);
    within(wideBody, wide);
    expect(wideBody.top).toBeCloseTo(wide.top + 96 * 0.44, 6);
    within(pictureBody(192, 280, 1), pictureBox(192, 280, 1));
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
