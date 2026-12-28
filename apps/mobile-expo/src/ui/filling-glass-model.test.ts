import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { GLASS } from "./boot-model";
import {
  DROP,
  dropAt,
  EMPTY,
  FAR,
  farAt,
  fullAt,
  GLASS_AFTER,
  glassTop,
  NEAR,
  nearAt,
  Pouring,
  STOPS,
  SURFACE,
  TURN_MS,
} from "./filling-glass-model";

const file = (...path: string[]) => join(__dirname, "..", "..", ...path);
const read = (...path: string[]) => readFileSync(file(...path), "utf8").replace(/\r\n/g, "\n");
const glass = read("src", "ui", "filling-glass.tsx");
const loading = read("src", "ui", "loading.tsx");
/** A PNG's width and height, from its header. */
const size = (name: string) => {
  const png = readFileSync(file("assets", name));
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

describe("the glass that fills", () => {
  it("is empty as the splash screen's, is full in about two seconds, and comes round to empty", () => {
    expect(fullAt(0)).toBe(0);
    expect(fullAt(1900)).toBe(1);
    expect(fullAt(3000)).toBe(1);
    expect(fullAt(TURN_MS)).toBe(0);
    for (const values of [DROP, NEAR, FAR]) {
      expect(values).toHaveLength(STOPS.length);
      expect(values.at(-1)).toBeCloseTo(values[0]!); // the turn starts over without a jump
    }
    expect(DROP[0]).toBe(EMPTY);
  });

  it("never spills: no wine above the full glass, none in sight when it is empty, and a gentle surface", () => {
    for (let ms = 0; ms <= TURN_MS; ms += 20) {
      expect(dropAt(ms)).toBeGreaterThanOrEqual(0);
      expect(dropAt(ms)).toBeLessThanOrEqual(EMPTY);
      expect(Math.abs(nearAt(ms))).toBeLessThan(7);
      expect(Math.abs(farAt(ms))).toBeLessThan(7);
    }
    // the bowl's bottom is 372 of the drawing's 600 pixels down
    expect(SURFACE + EMPTY).toBeGreaterThan((372 * GLASS) / 600);
    expect(nearAt(0)).toBeCloseTo(0);
    expect(farAt(0)).toBeCloseTo(0);
  });

  it("is the logo's own drawing: the wine is in the splash glass's frame, and only its colour is the app's", () => {
    expect(size("splash-wine.png")).toEqual(size("splash-icon.png"));
    expect(size("splash-wine.png")).toEqual(size("splash-icon-dark.png"));
    for (const name of ["splash-icon.png", "splash-icon-dark.png", "splash-wine.png"])
      expect(glass).toContain(`../../assets/${name}`);
  });

  it("moves on the native side only, with the window and its picture on opposite ways", () => {
    expect(glass).not.toContain("useNativeDriver: false");
    expect(glass).toContain("transform: [{ translateY: drop.down }, { rotate: tilt.there }]");
    expect(glass).toContain("transform: [{ rotate: tilt.back }, { translateY: drop.up }]");
    // an easing in an interpolation is refused by the native side
    expect(glass.match(/easing:/g)).toHaveLength(1);
  });

  it("is still and full under Reduce Motion, and nothing moves on a page out of view", () => {
    expect(glass).toContain("const pours = moving && !reduced;");
    expect(glass).toContain("tilt={reduced ? null : near}");
    expect(loading).toContain("<FillingGlass moving={inView} />");
  });
});

describe("a page that waits", () => {
  it("shows no glass for a short wait, and keeps nothing on the screen for its sake", () => {
    expect(GLASS_AFTER).toBe(300);
    expect(loading).toContain("setTimeout(() => setDue(true), GLASS_AFTER)");
    expect(loading).toContain("{there ? (");
  });

  it("has it in the middle of the screen, where the launch scene's is, or under what stands there", () => {
    // Home on an 852 high phone, 170 points of greeting above it
    expect(170 + glassTop(170, 852, 16) + GLASS / 2).toBe(852 / 2);
    expect(glassTop(0, 852, 16) + GLASS / 2).toBe(852 / 2);
    expect(glassTop(600, 667, 16)).toBe(16);
  });
});

describe("one clock for every glass", () => {
  const clock = () => ({ start: vi.fn(), stop: vi.fn() });

  it("the page's glass goes on where the launch scene's is, and the last one stops it", () => {
    const one = clock();
    const pouring = new Pouring(one);
    const launch = pouring.begin();
    const page = pouring.begin();
    launch();
    launch(); // gone once
    expect(one.start).toHaveBeenCalledTimes(1);
    expect(one.stop).not.toHaveBeenCalled();
    page();
    expect(one.stop).toHaveBeenCalledTimes(1);
  });

  it("the next wait starts with an empty glass", () => {
    const one = clock();
    const pouring = new Pouring(one);
    pouring.begin()();
    pouring.begin();
    expect(one.start).toHaveBeenCalledTimes(2);
  });
});
