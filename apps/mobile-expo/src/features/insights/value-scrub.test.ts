import { readFileSync } from "node:fs";
import { join } from "node:path";
import { valueLineShape } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { monthAt, monthUnder } from "./value-scrub";

const { points } = valueLineShape([100, 300, 200, 400], { width: 324, height: 144, pad: 12 }); // at 12, 112, 212, 312

describe("a finger on the value over time", () => {
  it("reads the nearest month, and stays at the end it went past", () => {
    expect(monthAt(points, 12)).toBe(0);
    expect(monthAt(points, 61)).toBe(0);
    expect(monthAt(points, 63)).toBe(1);
    expect(monthAt(points, 250)).toBe(2);
    expect(monthAt(points, -80)).toBe(0);
    expect(monthAt(points, 900)).toBe(3);
  });

  it("answers once for each month, never twice for the same", () => {
    let read = 3;
    const ticks: number[] = [];
    for (let x = 324; x >= 0; x -= 4) {
      const month = monthUnder(points, x, read);
      if (month === null) continue;
      read = month;
      ticks.push(month);
    }
    expect(ticks).toEqual([2, 1, 0]);
    expect(monthUnder(points, 5, 0)).toBeNull();
    expect(monthUnder([], 5, 0)).toBeNull();
  });

  it("is wired so: a tick and a rolling amount for each month, the page's scroll left alone, VoiceOver as it was", () => {
    const charts = readFileSync(join(__dirname, "charts.tsx"), "utf8");
    expect(charts).toMatch(/read\.current = month;\s+tick\(\);\s+setChosen\(month\);/);
    expect(charts).toContain("<RollingNumber text={point.text}");
    expect(charts).toContain("failOffsetY: [-SLIDE_SLANT, SLIDE_SLANT]");
    expect(charts).toContain('accessibilityRole="adjustable"');
  });
});
