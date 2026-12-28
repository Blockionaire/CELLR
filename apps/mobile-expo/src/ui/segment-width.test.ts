import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { narrowSegmentMin, SEGMENT_MIN, segmentsPerLine } from "./segment-width";
import { spacing } from "./tokens";

// A 375-point iPhone, less the screen's gutters: the Cellar's view switch.
const ROW = 375 - 2 * spacing.gutter;

describe("the narrow segmented switch", () => {
  it("keeps four views on one line on a 375-point iPhone, also one and two type sizes up", () => {
    for (const fontScale of [0.82, 1, 1.12, 1.24]) {
      const min = narrowSegmentMin(4, ROW, fontScale);
      expect(segmentsPerLine(4, ROW, min)).toBe(4);
    }
  });

  it("goes two to a line at the larger sizes, never three and one", () => {
    for (const fontScale of [1.35, 1.65, 2, 3.1]) {
      const min = narrowSegmentMin(4, ROW, fontScale);
      expect(segmentsPerLine(4, ROW, min)).toBeLessThanOrEqual(2);
      expect(min).toBeGreaterThanOrEqual(64 * fontScale - 1);
    }
  });

  it("grows with the type, and is narrower than the default only where it fits", () => {
    expect(narrowSegmentMin(4, ROW, 1)).toBe(64);
    expect(narrowSegmentMin(4, ROW, 1.24)).toBe(80);
    expect(narrowSegmentMin(4, ROW, 1)).toBeLessThan(SEGMENT_MIN);
  });
});

describe("Segmented's minOptionWidth", () => {
  // The source with its line breaks and indents as single spaces, so a reformat does not break the test.
  const read = (path: string) => readFileSync(join(__dirname, path), "utf8").replace(/\s+/g, " ");
  const choice = read("choice.tsx");
  const cellar = read("../features/cellar/cellar-screen.tsx");

  it("is a prop: the default of 120 stays for every other switch", () => {
    expect(choice).toContain("minWidth: SEGMENT_MIN,");
    expect(choice).toContain("minOptionWidth?: number;");
    expect(choice).toContain(
      "minOptionWidth === undefined ? null : { minWidth: minOptionWidth, paddingHorizontal: space.sm },",
    );
  });

  it("is given only by the Cellar's view switch, from the screen's width and text size", () => {
    expect(cellar).toContain(
      "minOptionWidth={narrowSegmentMin(views.length, screenWidth - 2 * spacing.gutter, fontScale)}",
    );
  });
});
