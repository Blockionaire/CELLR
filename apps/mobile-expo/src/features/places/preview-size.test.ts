import { describe, expect, it } from "vitest";
import { BAR_HEIGHT } from "../../ui/tab-bar-model";
import {
  fitScale,
  MIN_PREVIEW,
  NAV_BAR,
  pageChrome,
  previewHeight,
  SHEET_OFFSET,
  SHEET_OWN,
  sheetChrome,
} from "./preview-size";

// window height and the safe-area insets of three phones; the tab bar as the app lays it out over the home indicator
const SE = { height: 667, fontScale: 1, top: 20, bottom: 0 };
const PRO = { height: 852, fontScale: 1, top: 59, bottom: 34 };
const MAX = { height: 956, fontScale: 1, top: 62, bottom: 34 };
const tabBar = (phone: { bottom: number }) => BAR_HEIGHT + phone.bottom;
const page = (phone: typeof SE) => previewHeight(phone, pageChrome(phone, tabBar(phone)));
const sheet = (phone: typeof SE) => previewHeight(phone, sheetChrome(phone));

describe("what the page and the sheet keep for themselves", () => {
  it("is measured: the insets and the tab bar, plus the bars iOS and the sheet draw", () => {
    expect(pageChrome({ top: 59 }, 98)).toBe(59 + NAV_BAR + 98);
    expect(sheetChrome({ top: 59, bottom: 34 })).toBe(59 + SHEET_OFFSET + SHEET_OWN + 34);
  });
});

describe("the new-place preview's height", () => {
  it("leaves most of the room to the controls, on every phone, page and sheet", () => {
    for (const phone of [SE, PRO, MAX])
      for (const box of [page(phone), sheet(phone)]) {
        expect(box).toBeGreaterThanOrEqual(MIN_PREVIEW);
        expect(box / phone.height).toBeLessThanOrEqual(0.33);
      }
  });
  it("is smaller on a short phone, in a sheet, and with large text", () => {
    expect(page(SE)).toBeLessThan(page(PRO));
    expect(sheet(SE)).toBeLessThan(page(SE));
    expect(page({ ...PRO, fontScale: 1.5 })).toBeLessThan(page(PRO));
    // an iPhone SE: about a quarter of the window on the page and in the sheet
    expect(page(SE)).toBe(172);
    expect(sheet(SE)).toBe(153);
  });
  it("never goes below a picture that still shows the shelves", () => {
    expect(sheet({ height: 568, fontScale: 3, top: 20, bottom: 0 })).toBe(MIN_PREVIEW);
  });
});

describe("fitting the drawing into it", () => {
  it("shrinks every part alike, never grows", () => {
    expect(fitScale({ width: 300, height: 600 }, { width: 343, height: 240 })).toBe(0.4);
    expect(fitScale({ width: 686, height: 100 }, { width: 343, height: 240 })).toBe(0.5);
    expect(fitScale({ width: 100, height: 100 }, { width: 343, height: 240 })).toBe(1);
  });
});
