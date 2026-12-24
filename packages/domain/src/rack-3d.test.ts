import { describe, expect, it } from "vitest";
import { BOTTLE_LENGTH, LABEL_ASPECT, SHAPES, coverCrop, labelBand, labelWrap } from "./rack-3d";

describe("the label on a bottle on display", () => {
  it("sits on the body, a little off the glass", () => {
    for (const shape of ["bordeaux", "burgundy", "champagne"] as const) {
      const band = labelBand(shape);
      expect(band.from).toBeCloseTo(0.16 * BOTTLE_LENGTH);
      expect(band.to).toBeGreaterThan(band.from);
      expect(band.to).toBeLessThanOrEqual(SHAPES[shape].bodyEnd * BOTTLE_LENGTH);
      expect(band.radius).toBeGreaterThan(SHAPES[shape].radius);
    }
  });

  it("wraps far enough round to keep its picture's proportions, centred on the front", () => {
    const front = labelWrap("bordeaux", LABEL_ASPECT, "front");
    const height = front.top - front.bottom;
    // the arc's length over the label's height is the picture's own aspect
    expect((front.thetaLength * front.radius) / height).toBeCloseTo(LABEL_ASPECT);
    expect(front.thetaStart + front.thetaLength / 2).toBeCloseTo(0);
  });

  it("never wraps further than most of the way round", () => {
    expect(labelWrap("burgundy", 2.4, "front").thetaLength).toBe(2.6);
    expect(labelWrap("burgundy", 2.4, "back").thetaLength).toBe(2.2);
  });

  it("puts the back label opposite and a little lower", () => {
    const front = labelWrap("champagne", 0.7, "front");
    const back = labelWrap("champagne", 0.7, "back");
    expect(back.thetaStart + back.thetaLength / 2).toBeCloseTo(Math.PI);
    expect(back.bottom).toBe(front.bottom);
    expect(back.top - back.bottom).toBeCloseTo((front.top - front.bottom) * 0.84);
  });
});

describe("the middle of a picture in a frame of another shape", () => {
  it("takes all of a picture of the same shape", () => {
    expect(coverCrop(0.8, 0.8)).toEqual({ repeat: [1, 1], offset: [0, 0] });
  });

  it("crops the sides of a wider picture, and the top and foot of a taller one", () => {
    const wide = coverCrop(1.6, 0.8);
    expect(wide.repeat[0]).toBeCloseTo(0.5);
    expect(wide.offset[0]).toBeCloseTo(0.25);
    expect(wide.repeat[1]).toBe(1);
    const tall = coverCrop(0.4, 0.8);
    expect(tall.repeat).toEqual([1, 0.5]);
    expect(tall.offset).toEqual([0, 0.25]);
  });

  it("turns a picture uploaded first row first the right way up", () => {
    const { repeat, offset } = coverCrop(0.4, 0.8, true);
    // the label's foot (v = 0) shows the crop's foot, its top (v = 1) the crop's top, in the unflipped picture
    expect(offset[1]).toBeCloseTo(0.75);
    expect(offset[1] + repeat[1]).toBeCloseTo(0.25);
  });
});
