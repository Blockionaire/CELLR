import { describe, expect, it, vi } from "vitest";
import { createPlacer, MAX_ZOOM, Placing } from "./placing";

const FRAME = 240;
const landscape = { width: 1600, height: 1200 };

describe("a photo in its circle", () => {
  it("starts as its middle square, as large as it can be", () => {
    const p = new Placing(landscape, FRAME);
    expect([p.width, p.height]).toEqual([320, 240]);
    expect(p.crop()).toEqual({ x: 200, y: 0, size: 1200 });
  });

  it("follows a finger, and what is under the circle is what is kept", () => {
    const p = new Placing(landscape, FRAME);
    p.drag(20, 0); // 20 points to the right: 100 pixels more of its left
    expect(p.crop()).toEqual({ x: 100, y: 0, size: 1200 });
  });

  it("gives a little past its edge under a finger, and goes back", () => {
    const p = new Placing(landscape, FRAME);
    p.drag(500, 60);
    const shown = p.shown();
    expect(shown.x).toBeGreaterThan(40);
    expect(shown.x).toBeLessThan(40 + FRAME);
    expect(shown.y).toBeGreaterThan(0);
    expect(shown.y).toBeLessThan(60);
    expect(p.settle()).toEqual({ x: 40, y: 0, zoom: 1 });
    expect(p.crop()).toEqual({ x: 0, y: 0, size: 1200 });
  });

  it("zooms about the point between the fingers", () => {
    const p = new Placing(landscape, FRAME);
    p.zoomBy(2, 60, 0);
    expect(p.settle()).toEqual({ x: -60, y: 0, zoom: 2 });
    // the point 60 points right of the middle was at 800 + 300 = 1100 pixels, and still is
    const crop = p.crop();
    expect(crop.size).toBe(600);
    expect(crop.x + 300 + 60 * (600 / FRAME)).toBe(1100);
  });

  it("is never kept smaller than the circle nor more than three times as large", () => {
    const p = new Placing(landscape, FRAME);
    p.zoomBy(0.5);
    expect(p.shown().zoom).toBeLessThan(1);
    expect(p.shown().zoom).toBeGreaterThan(0.5);
    expect(p.settle().zoom).toBe(1);
    p.zoomBy(9);
    expect(p.shown().zoom).toBeGreaterThan(MAX_ZOOM);
    expect(p.shown().zoom).toBeLessThan(MAX_ZOOM + 1);
    expect(p.settle().zoom).toBe(MAX_ZOOM);
    expect(p.crop().size).toBe(400);
  });

  it("never asks for a pixel past the photo's edge, whatever the numbers", () => {
    for (const photo of [landscape, { width: 853, height: 1137 }, { width: 301, height: 301 }])
      for (const [dx, dy, z] of [
        [999, 999, 1.37],
        [-999, -999, 2.71],
        [13.3, -7.7, 3],
      ] as const) {
        const p = new Placing(photo, 263);
        p.zoomBy(z, 31, -17);
        p.drag(dx, dy);
        const crop = p.crop();
        for (const n of [crop.x, crop.y, crop.size]) expect(Number.isInteger(n)).toBe(true);
        expect(crop.x).toBeGreaterThanOrEqual(0);
        expect(crop.y).toBeGreaterThanOrEqual(0);
        expect(crop.x + crop.size).toBeLessThanOrEqual(photo.width);
        expect(crop.y + crop.size).toBeLessThanOrEqual(photo.height);
      }
  });
});

describe("the camera asks, the page answers", () => {
  const photo = { uri: "file:///cache/a.jpg", width: 10, height: 10 };
  it("with the square, once", async () => {
    const onChange = vi.fn();
    const placer = createPlacer(onChange);
    const asked = placer.place(photo);
    expect(onChange).toHaveBeenLastCalledWith(photo);
    placer.done({ x: 0, y: 0, size: 10 });
    placer.done(null);
    expect(await asked).toEqual({ x: 0, y: 0, size: 10 });
    expect(onChange.mock.calls).toEqual([[photo], [null]]);
  });

  it("or with nothing, when the page goes away or another photo comes", async () => {
    const placer = createPlacer(() => undefined);
    const first = placer.place(photo);
    const second = placer.place(photo);
    expect(await first).toBeNull();
    placer.done(null);
    expect(await second).toBeNull();
  });
});
