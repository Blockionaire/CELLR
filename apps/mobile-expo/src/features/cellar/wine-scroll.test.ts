import { describe, expect, it } from "vitest";
import {
  pageTop,
  STAGE_SHRUNK,
  stageScroll,
  TITLE_RISE,
  titleRise,
  type Range,
} from "./wine-scroll";

/** What an Animated interpolation gives for `y`, clamped, as React Native computes it. */
function at(range: Range, y: number): number {
  const { inputRange: i, outputRange: o } = range;
  if (y <= i[0]!) return o[0]!;
  if (y >= i[i.length - 1]!) return o[o.length - 1]!;
  for (let k = 1; k < i.length; k++)
    if (y <= i[k]!) {
      const share = (y - i[k - 1]!) / (i[k]! - i[k - 1]!);
      return o[k - 1]! + share * (o[k]! - o[k - 1]!);
    }
  return o[o.length - 1]!;
}

describe("where the page starts", () => {
  const sizes = { inset: 59, gutter: 20, bar: 52, lift: 16 };
  it("is under the buttons, or with an offline line right below that line", () => {
    expect(pageTop(sizes, 0)).toBe(79);
    // the stage is pulled up by `lift`: its top is where the line ends, however many lines of words it has
    for (const line of [40, 78]) expect(pageTop(sizes, line) - sizes.lift).toBe(59 + 52 + line);
  });
});

describe("the stage as the page scrolls", () => {
  const stage = stageScroll(336);

  it("is itself at rest, and when pulled down (a refresh) it neither grows nor moves", () => {
    for (const y of [0, -80]) {
      expect(at(stage.scale, y)).toBe(1);
      expect(at(stage.shows, y)).toBe(1);
    }
  });

  it("shrinks and fades as it goes up with the page, and is gone before its floor reaches the top", () => {
    expect(at(stage.scale, 168)).toBeCloseTo((1 + STAGE_SHRUNK) / 2, 6);
    expect(at(stage.scale, 336)).toBe(STAGE_SHRUNK);
    // it shows fully while most of it is on the page, then fades
    expect(at(stage.shows, 134)).toBe(1);
    expect(at(stage.shows, 336 * 0.6)).toBeCloseTo(0.5, 6);
    expect(at(stage.shows, 336 * 0.8)).toBe(0);
  });

  it("goes up with the page, never held back behind the report row and the name under it", () => {
    expect(Object.keys(stage).sort()).toEqual(["scale", "shows"]);
  });

  it("never goes past its ends, however far the page scrolls", () => {
    expect(at(stage.scale, 5000)).toBe(STAGE_SHRUNK);
    expect(at(stage.shows, 5000)).toBe(0);
  });

  it("only ever shrinks and fades as the page goes up", () => {
    let scale = 1;
    let shows = 1;
    for (let y = 0; y <= 400; y += 8) {
      expect(at(stage.scale, y)).toBeLessThanOrEqual(scale);
      expect(at(stage.shows, y)).toBeLessThanOrEqual(shows);
      scale = at(stage.scale, y);
      shows = at(stage.shows, y);
    }
  });
});

describe("the name in the bar", () => {
  // the name's line ends 520 points down the content; the bar ends 100 points from the top of the screen
  const rise = titleRise(520, 100, 44, false);

  it("waits out of sight until the name's own line has gone under the bar", () => {
    expect(at(rise, 0)).toBe(44);
    expect(at(rise, 419)).toBe(44);
    expect(at(rise, 420)).toBe(44);
  });

  it("then rises into place over a short distance, and stays", () => {
    expect(at(rise, 420 + TITLE_RISE / 2)).toBeCloseTo(22, 6);
    expect(at(rise, 420 + TITLE_RISE)).toBe(0);
    expect(at(rise, 3000)).toBe(0);
  });

  it("under Reduce Motion is there or not, at the same point, without gliding", () => {
    const still = titleRise(520, 100, 44, true);
    expect(at(still, 420)).toBe(44);
    expect(at(still, 421)).toBe(0);
  });

  it("is never above its place, even for a name that starts under the bar", () => {
    const high = titleRise(60, 100, 44, false);
    expect(high.inputRange[0]).toBe(0);
    expect(at(high, -40)).toBe(44);
  });
});
