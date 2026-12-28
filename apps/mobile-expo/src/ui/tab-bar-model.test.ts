import { describe, expect, it } from "vitest";
import { over, read } from "./page-light-model";
import { BAR_HEIGHT, DISC, DISC_LIFT, PILL, PILL_TOP, pillLeft, RING, VEIL } from "./tab-bar-model";
import { clearOf } from "./tab-bar-space";
import { maison, MIN_TOUCH, noir } from "./tokens";

const luminance = (hex: string) => {
  const [r, g, b] = read(hex).rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const veiled = (tone: string, behind: string, veil: string) =>
  over(`rgba(${read(tone).rgb.join(", ")}, ${parseInt(veil, 16) / 255})`, behind);

describe("the tab bar", () => {
  it("gives every tab more than 44 points on the narrowest iPhone", () => {
    expect(320 / 5).toBeGreaterThanOrEqual(MIN_TOUCH);
    expect(BAR_HEIGHT).toBeGreaterThanOrEqual(MIN_TOUCH);
  });

  it("puts the pill in the middle of its tab", () => {
    for (const width of [320, 375, 430])
      for (let i = 0; i < 5; i++)
        expect(pillLeft(i, 5, width) + PILL.width / 2).toBeCloseTo((width / 5) * (i + 0.5));
  });

  it("lifts the Scan button out of the bar, clear of its label", () => {
    const top = PILL_TOP - DISC_LIFT;
    expect(top).toBeLessThan(0);
    expect(top + DISC + RING).toBeLessThanOrEqual(PILL_TOP + PILL.height + RING);
  });

  it("keeps its labels readable with pure black or white under the glass", () => {
    for (const [skin, veil] of [
      [maison, VEIL.light],
      [noir, VEIL.dark],
    ] as const)
      for (const behind of ["#000000", "#ffffff"]) {
        const bar = veiled(skin.canvas, behind, veil);
        for (const ink of [skin.ink2, skin.ink]) expect(contrast(ink, bar)).toBeGreaterThan(4.5);
        // a symbol, on the pill as well: 3:1
        expect(contrast(skin.accentFg, veiled(skin.accent, bar, "26"))).toBeGreaterThan(3);
      }
  });
});

describe("the room a page leaves for the bar", () => {
  it("comes on top of the padding the page already has at its end", () => {
    expect(clearOf({ padding: 20 }, 64)).toEqual({ paddingBottom: 84 });
    expect(clearOf({ padding: 20, paddingVertical: 8 }, 64)).toEqual({ paddingBottom: 72 });
    expect(clearOf({ padding: 20, paddingBottom: 0 }, 64)).toEqual({ paddingBottom: 64 });
    expect(clearOf(undefined, 64)).toEqual({ paddingBottom: 64 });
  });
});

describe("the page's light on dark", () => {
  it("leaves every ink on the page readable where it is brightest", () => {
    const brightest = over(noir.pageGlow, noir.canvas);
    for (const ink of [noir.ink, noir.ink2, noir.ink3, noir.accentFg, noir.danger, noir.ok])
      expect(contrast(ink, brightest)).toBeGreaterThan(4.5);
  });
});
