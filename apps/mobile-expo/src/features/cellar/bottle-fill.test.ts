import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  bubbly,
  Calm,
  corkChange,
  corkOut,
  fillWidth,
  FULL,
  STAR_MAX,
  STAR_MIN,
  starRow,
  SURFACE_REST,
  surfaceAtRest,
  surfaceOf,
} from "./bottle-fill";
import { BOTTLE_SLIDE_START, scoreAtX, SLIDE_START, STAR_GAP } from "./forms";

const ROW = 40 * 5 + STAR_GAP * 4;

describe("how far the wine reaches", () => {
  const STAR = 40;
  const edge = (star: number) => (star - 1) * (STAR + STAR_GAP) + STAR; // where a whole star's fill ends

  it("is where the stars' fill ends: empty without stars, the whole row at five", () => {
    expect(fillWidth(null, STAR)).toBe(0);
    expect(fillWidth(FULL, STAR)).toBe(ROW);
    expect(fillWidth(2, STAR)).toBe(edge(1)); // one star, the lowest a score goes
    expect(fillWidth(6, STAR)).toBe(edge(3)); // a whole star ends at its own edge, not in the gap
    expect(fillWidth(5, STAR)).toBeCloseTo(2 * (STAR + STAR_GAP) + STAR / 2); // 2.5 stars
    expect(fillWidth(8.4, STAR)).toBeCloseTo(4 * (STAR + STAR_GAP) + 0.2 * STAR); // 4.2 stars
  });

  it("never runs out of the bottle, and is nothing before the stars have a size", () => {
    expect(fillWidth(12, STAR)).toBe(ROW);
    expect(fillWidth(-1, STAR)).toBe(0);
    expect(fillWidth(8, 0)).toBe(0);
    expect(fillWidth(8, Number.NaN)).toBe(0);
  });

  it("ends under the finger, as the stars do, to within a tenth of a star", () => {
    for (const x of [40, 101, 160, 192, 223]) {
      expect(Math.abs(fillWidth(scoreAtX(x, STAR), STAR) - x)).toBeLessThanOrEqual(
        STAR / 20 + 0.01,
      );
    }
  });
});

describe("the row of stars under the bottle", () => {
  it("spreads across the sheet's width, the stars growing with the room", () => {
    const iPhone = starRow(350); // a 390-point iPhone less the sheet's margins
    expect(iPhone.width).toBeCloseTo(350);
    expect(iPhone.size).toBe(STAR_MAX);
    expect(iPhone.gap).toBeGreaterThan(STAR_GAP);
    const small = starRow(280); // a small phone
    expect(small.width).toBeCloseTo(280);
    expect(small.size).toBeGreaterThanOrEqual(STAR_MIN);
    expect(small.size).toBeLessThan(STAR_MAX);
  });

  it("is the stars as they were before the width is known or on a very narrow screen", () => {
    for (const width of [0, Number.NaN, 200]) {
      expect(starRow(width)).toEqual({ size: STAR_MIN, gap: STAR_GAP, width: ROW });
    }
  });

  it("fills the bottle exactly at five stars, wherever the row ends", () => {
    for (const width of [224, 280, 350, 400]) {
      const row = starRow(width);
      expect(fillWidth(FULL, row.size, row.gap)).toBeCloseTo(row.width);
    }
  });
});

describe("the wine's surface", () => {
  it("swings with the finger's speed, up to a full swing, and rests slightly curved", () => {
    expect(surfaceOf(0, false)).toBe(SURFACE_REST);
    expect(surfaceOf(450, false)).toBeGreaterThan(SURFACE_REST);
    expect(surfaceOf(-450, false)).toBe(surfaceOf(450, false));
    expect(surfaceOf(5000, false)).toBe(1);
    expect(surfaceOf(Number.NaN, false)).toBe(SURFACE_REST);
    expect(surfaceAtRest(false)).toBe(SURFACE_REST);
  });

  it("is straight and still under Reduce Motion", () => {
    expect(surfaceOf(5000, true)).toBe(0);
    expect(surfaceAtRest(true)).toBe(0);
  });
});

describe("the cork and the bubbles", () => {
  it("pops at five stars only, and never under Reduce Motion", () => {
    expect(corkOut(FULL, false)).toBe(true);
    expect(corkOut(9.8, false)).toBe(false);
    expect(corkOut(null, false)).toBe(false);
    expect(corkOut(FULL, true)).toBe(false);
  });

  it("says when it comes out and goes back in, once", () => {
    expect(corkChange(9.8, FULL, false)).toBe("out");
    expect(corkChange(FULL, FULL, false)).toBeNull();
    expect(corkChange(FULL, 9.8, false)).toBe("in");
    expect(corkChange(FULL, null, false)).toBe("in");
    expect(corkChange(9.8, FULL, true)).toBeNull();
  });

  it("has bubbles in sparkling wine only, none under Reduce Motion and none in an empty bottle", () => {
    expect(bubbly("sparkling", false, true)).toBe(true);
    expect(bubbly("sparkling", true, true)).toBe(false);
    expect(bubbly("sparkling", false, false)).toBe(false);
    for (const type of ["red", "white", "rose", "orange", "dessert", "fortified"] as const)
      expect(bubbly(type, false, true)).toBe(false);
  });
});

describe("stopping the surface's wave", () => {
  it("is for the newest coming to rest, finished or cut short, when no finger slides", () => {
    const calm = new Calm();
    const first = calm.begin();
    const second = calm.begin();
    expect(calm.stops(first, false)).toBe(false); // cut short by the second: it does not stop that one
    expect(calm.stops(second, true)).toBe(false); // a finger slides: the wave goes on
    expect(calm.stops(second, false)).toBe(true);
  });

  it("is nobody's once nothing comes to rest any more (Reduce Motion, the control gone)", () => {
    const calm = new Calm();
    const turn = calm.begin();
    calm.end();
    expect(calm.stops(turn, false)).toBe(false);
  });
});

describe("a slide on the bottle", () => {
  it("starts only further sideways than one on the stars", () => {
    expect(BOTTLE_SLIDE_START).toBeGreaterThanOrEqual(SLIDE_START * 2);
  });
});

describe("the rating bottle in the stars", () => {
  const parts = readFileSync(join(__dirname, "parts.tsx"), "utf8");
  const bottle = readFileSync(join(__dirname, "rating-bottle.tsx"), "utf8");

  it("is drawn only with the wine's kind, inside the stars' one adjustable element", () => {
    expect(parts).toMatch(
      /<RatingBottle\s+motion=\{slider\}\s+rated=\{score !== null\}\s+reduced=\{reduced\}\s+type=\{type\}\s+width=\{row\.width\}\s+\/>/,
    );
    expect(bottle).toContain("accessibilityElementsHidden");
    expect(bottle).toContain('pointerEvents="none"');
  });

  it("moves only by transforms on the native driver", () => {
    expect(bottle).not.toMatch(/useNativeDriver: false/);
    expect(parts).not.toMatch(/useNativeDriver: false/);
    expect(bottle).toContain("transform: [{ translateX: motion.fill }]");
  });

  it("follows the finger while it slides, and steps with the score under Reduce Motion", () => {
    expect(parts).toContain("onUpdate: (event) => slider.slideMove(event.x, event.velocityX),");
    expect(parts).toContain("this.fill.setValue(this.fillOf(this.score.shown));");
    // the stars, the touch and the wine use one row
    expect(parts).toContain("scoreAtX(x, this.row.size, this.row.gap)");
    expect(parts).toContain("starAtX(x, this.row.size, this.row.gap)");
    expect(parts).toContain("if (!this.sliding) this.fillTo(score);");
  });

  it("takes a tap only on the stars, and a slide on the bottle only when clearly sideways", () => {
    expect(parts).toContain("<GestureDetector gesture={bottleSlide}>");
    expect(parts).toContain("activeOffsetX: [-BOTTLE_SLIDE_START, BOTTLE_SLIDE_START],");
    expect(parts).toMatch(
      /const bottleSlide = usePanGesture\(\{[^}]*failOffsetY: \[-SLIDE_SLANT, SLIDE_SLANT\],/,
    );
    // the tap is only in the stars' own gesture, around their row
    expect(parts.match(/useTapGesture\(/g)).toHaveLength(1);
    expect(parts).toMatch(
      /<GestureDetector gesture=\{touch\}>\s*<View collapsable=\{false\} style=\{styles\.starsTouch\}>/,
    );
  });

  it("stops the wave whatever ends the surface's spring, and under Reduce Motion", () => {
    expect(parts).toContain("if (this.calm.stops(turn, this.sliding)) this.stopWave();");
    expect(parts).toContain("if (!this.sliding) this.rest(surfaceOf(600, false));");
    expect(parts).toMatch(
      /if \(reduced && !this\.reduced\) \{[^}]*this\.calm\.end\(\);\s*this\.stopWave\(\);/,
    );
  });

  it("moves the wine and the cork to a score set from outside", () => {
    expect(parts).toContain(
      "if (!this.sliding && this.score.shown !== this.drawn) this.draw(this.score.shown);",
    );
    expect(parts).toMatch(
      /private draw\(score: number \| null\) \{[^}]*corkChange\(this\.drawn, score, this\.reduced\);/,
    );
  });
});
