import { describe, expect, it } from "vitest";
import { fitScale, MIN_PREVIEW, previewHeight } from "./preview-size";

const SE = { height: 667, fontScale: 1 };
const PRO = { height: 852, fontScale: 1 };
const MAX = { height: 956, fontScale: 1 };

describe("the new-place preview's height", () => {
  it("leaves most of the room to the controls, on every phone, page and sheet", () => {
    for (const phone of [SE, PRO, MAX])
      for (const where of ["page", "sheet"] as const) {
        const box = previewHeight(phone, where);
        expect(box).toBeGreaterThanOrEqual(MIN_PREVIEW);
        expect(box / phone.height).toBeLessThanOrEqual(0.36);
      }
  });
  it("is smaller on a short phone, in a sheet, and with large text", () => {
    expect(previewHeight(SE, "page")).toBeLessThan(previewHeight(PRO, "page"));
    expect(previewHeight(SE, "sheet")).toBeLessThan(previewHeight(SE, "page"));
    expect(previewHeight({ ...PRO, fontScale: 1.5 }, "page")).toBeLessThan(
      previewHeight(PRO, "page"),
    );
    // an iPhone SE: about a quarter of the window on the page, a fifth in the sheet
    expect(previewHeight(SE, "page")).toBe(178);
    expect(previewHeight(SE, "sheet")).toBe(140);
  });
  it("never goes below a picture that still shows the shelves", () => {
    expect(previewHeight({ height: 568, fontScale: 3 }, "sheet")).toBe(MIN_PREVIEW);
  });
});

describe("fitting the drawing into it", () => {
  it("shrinks every part alike, never grows", () => {
    expect(fitScale({ width: 300, height: 600 }, { width: 343, height: 240 })).toBe(0.4);
    expect(fitScale({ width: 686, height: 100 }, { width: 343, height: 240 })).toBe(0.5);
    expect(fitScale({ width: 100, height: 100 }, { width: 343, height: 240 })).toBe(1);
  });
});
