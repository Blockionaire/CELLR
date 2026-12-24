import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isArmed, rowAt, SWIPE_AT, SWIPE_START } from "./swipe";

const at = (went: number) => SWIPE_START + went;

describe("swiping a row", () => {
  it("follows the finger without a jump at its start, and never to the left", () => {
    expect(rowAt(SWIPE_START)).toBe(0);
    expect(rowAt(at(1))).toBe(1);
    expect(rowAt(-40)).toBe(0);
  });

  it("counts from 88 points on, and from there the row holds back", () => {
    expect(isArmed(at(SWIPE_AT - 1))).toBe(false);
    expect(isArmed(at(SWIPE_AT))).toBe(true);
    expect(rowAt(at(SWIPE_AT))).toBe(SWIPE_AT);
    expect(rowAt(at(SWIPE_AT + 100))).toBeCloseTo(SWIPE_AT + 33);
  });
});

/** The gesture and the page around it, read from the source: neither can run under Node. */
describe("the cellar's list on screen", () => {
  const read = (...path: string[]) => readFileSync(join(__dirname, ...path), "utf8");
  const swipe = read("swipe-favorite.tsx");
  const screen = read("cellar-screen.tsx");
  const glide = read("glide.tsx");
  const bar = read("search-bar.tsx");

  it("a swipe is one finger, clearly to the right; a scroll stays a scroll", () => {
    expect(swipe).toContain("maxPointers: 1,");
    expect(swipe).toContain("activeOffsetX: SWIPE_START,");
    expect(swipe).toContain("failOffsetX: -SWIPE_SLANT,");
    expect(swipe).toContain("failOffsetY: [-SWIPE_SLANT, SWIPE_SLANT],");
  });

  it("a swipe a phone took away stars nothing, and nothing is swiped without a way to star", () => {
    expect(swipe).toContain("onDeactivate: (event) => row.letGo(!event.canceled),");
    expect(swipe).toContain("enabled: onSwipe !== null,");
    expect(swipe).toContain("accessibilityElementsHidden");
  });

  it("the bar is the part that sticks: the first after the page's title", () => {
    expect(screen).toContain("stickyHeaderIndices={STICKS}");
    expect(screen).toContain("const STICKS = [1];");
    expect(screen).toContain("ListHeaderComponent={");
    // a list that takes views off the screen by where they were laid out would take the stuck bar too
    expect(screen).not.toContain("removeClippedSubviews");
  });

  it("the glass comes only once the list is under the bar", () => {
    expect(bar).toContain("<GlassFill");
    expect(bar).toContain("inputRange: [rest, rest + FROST_OVER],");
  });

  it("a glide moves transforms only, from a place read before the frame is painted", () => {
    expect(glide).toContain("useLayoutEffect(() => {");
    expect(glide).toContain("view.current.offsetTop");
    expect(glide).toContain("if (reduced) {");
    for (const source of [glide, swipe, screen, bar])
      expect(source).not.toContain("useNativeDriver: false");
  });
});
