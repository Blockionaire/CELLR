import { readFileSync } from "node:fs";
import { join } from "node:path";
import { valueKnown, valueLineShape, valueOverTime } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { monthAt, monthRead, monthUnder } from "./value-scrub";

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

  it("keeps the month that was chosen when a new month has begun, and else reads the latest", () => {
    const keys = (...months: string[]) => months.map((key) => ({ key }));
    const before = keys("2026-10", "2026-11", "2026-12");
    const after = keys("2026-11", "2026-12", "2027-01"); // read again: the oldest went, a new one came
    expect(monthRead(before, "2026-11")).toBe(1);
    expect(monthRead(after, "2026-11")).toBe(0);
    expect(monthRead(after, "2026-12")).toBe(1);
    expect(monthRead(after, null)).toBe(2);
    expect(monthRead(after, "2026-10")).toBe(2); // no longer there
  });

  it("tells a month without a known value from a cellar that was worth nothing", () => {
    // A was there in October and never had a value; the cellar was empty in November; B came in December
    const months = valueOverTime({
      spans: [
        { vintageId: "a", from: "2026-10-02T10:00:00Z", until: "2026-10-30T10:00:00Z" },
        { vintageId: "a", from: "2026-10-05T10:00:00Z", until: "2026-11-20T10:00:00Z" },
        { vintageId: "b", from: "2026-12-03T10:00:00Z", until: null },
      ],
      points: [{ vintageId: "b", cents: 4200, valuedAt: "2026-12-04T10:00:00Z" }],
      own: new Map(),
      today: new Map(),
      now: new Date("2026-12-28T10:00:00Z"),
    });
    expect(months.map((m) => [m.month, m.cents, valueKnown(m)])).toEqual([
      ["2026-10", 0, false],
      ["2026-11", 0, true],
      ["2026-12", 4200, true],
    ]);
    const screen = readFileSync(join(__dirname, "insights-screen.tsx"), "utf8");
    expect(screen).toContain("months.filter(valueKnown)");
    expect(screen).toContain(
      'valueKnown(m) ? amount(m.cents) : t("mobile.mine.insights.valueUnknown")',
    );
    expect(screen).toMatch(
      /months\.every\(valueKnown\) \? null : \([\s\S]{0,80}mobile\.mine\.insights\.valueGap/,
    );
    // on the screen and for VoiceOver from the same words
    const charts = readFileSync(join(__dirname, "charts.tsx"), "utf8");
    // the line stops there, and nothing is drawn as an amount
    expect(charts).toContain("points.map((p) => (p.known ? p.cents : null))");
    expect(charts.match(/dot\.y === null \? null : \(/g)).toHaveLength(2);
    expect(charts).toContain('<Text variant="headline">{point.text}</Text>');
    expect(charts).toContain("accessibilityValue={{ text: `${point.month}: ${point.text}` }}");
  });

  it("is wired so: a tick and a rolling amount for each month, the page's scroll left alone, VoiceOver as it was", () => {
    const charts = readFileSync(join(__dirname, "charts.tsx"), "utf8");
    expect(charts).toMatch(
      /read\.current = month;\s+tick\(\);\s+setChosen\(points\[month\]!\.key\);/,
    );
    expect(charts).toContain("<RollingNumber text={point.text}");
    expect(charts).toContain("failOffsetY: [-SLIDE_SLANT, SLIDE_SLANT]");
    expect(charts).toContain('accessibilityRole="adjustable"');
  });
});
