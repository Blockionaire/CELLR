import type { DrinkSummary } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  chartModel,
  chartYearRange,
  H,
  keepYear,
  phaseForYear,
  W,
  YearScrub,
} from "./drink-chart-model";

const drink = (from: number, until: number, position: number): DrinkSummary =>
  ({
    from,
    until,
    position,
    phase: "peak",
    uncertain: false,
    source: "rule",
    yearsLeft: null,
    yearsUntilOpen: null,
  }) as unknown as DrinkSummary;

describe("the drinking-window chart, by the web's drawing", () => {
  it("draws nothing for a wine without a window", () => {
    const none = { ...drink(2024, 2030, 0.5), from: null } as unknown as DrinkSummary;
    expect(chartModel(none, 2020, [], W, H)).toBeNull();
  });

  it("labels the window's two ends and, with room, the chart's", () => {
    const model = chartModel(drink(2024, 2034, 0.3), 2018, [], W, H)!;
    const labels = model.years.map((y) => y.label);
    expect(labels).toContain("2024");
    expect(labels).toContain("2034");
    expect(labels[0]).toBe("2018");
    expect(model.legend.best).toBe(`${model.bestFrom}–${model.bestUntil}`);
  });

  it("writes a short window as one label", () => {
    const model = chartModel(drink(2025, 2026, 0.5), 2005, [], W, H)!; // a long life, a short window
    expect(model.years.some((y) => y.label === "2025–2026")).toBe(true);
  });

  it("scales to the width it is given, and keeps today's word off the edges", () => {
    const narrow = chartModel(drink(2024, 2034, 0), 2018, [], W, H)!;
    const wide = chartModel(drink(2024, 2034, 0), 2018, [], W * 2, H * 2)!;
    expect(wide.today.x).toBeCloseTo(narrow.today.x * 2, 5);
    expect(wide.base).toBeCloseTo(narrow.base * 2, 5);
    const early = chartModel(drink(2024, 2034, -5), 2018, [], W, H)!;
    expect(early.todayLabel).toBeGreaterThanOrEqual(0.1);
  });

  it("puts a dot on the curve for each opened bottle, none for one without a date", () => {
    const model = chartModel(
      drink(2024, 2034, 0.4),
      2018,
      [{ openedAt: "2026-06-01" }, { openedAt: null }],
      W,
      H,
    )!;
    expect(model.marks).toHaveLength(1);
    expect(model.marks[0]!.y).toBeLessThan(model.base);
  });

  it("orders the three stretches from left to right", () => {
    const model = chartModel(drink(2024, 2034, 0.5), 2018, [], W, H)!;
    const [opening, best, ready] = model.bands;
    expect(opening!.x).toBeLessThan(best!.x);
    expect(best!.x).toBeLessThan(ready!.x);
  });
});

describe("choosing a year on the chart (the web's DrinkSheet)", () => {
  const window = drink(2024, 2034, 0.35); // today is the middle of 2027
  const model = chartModel(window, 2018, [], 320, 224)!;

  it("offers the chart's whole years, with this year as today's", () => {
    expect(model.pick.first).toBe(2018);
    expect(model.pick.thisYear).toBe(2027);
    expect(model.pick.last).toBeGreaterThan(2034);
    expect(chartYearRange(window, 2018)).toEqual({
      first: model.pick.first,
      last: model.pick.last,
      thisYear: 2027,
    });
  });

  it("keeps a year chosen before a refresh to the window as it is now", () => {
    // 2040 was chosen on a long window; the refreshed window ends sooner, so its chart ends sooner too
    const before = chartYearRange(drink(2024, 2040, 0.2), 2018)!;
    const after = chartYearRange(drink(2024, 2030, 0.5), 2018)!;
    expect(keepYear(2040, before)).toBe(2040);
    expect(after.last).toBeLessThan(2040);
    expect(keepYear(2040, after)).toBe(after.last);
  });

  it("finds the year under a finger, kept to the years there are", () => {
    expect(model.pick.yearAt(-50)).toBe(model.pick.first);
    expect(model.pick.yearAt(10_000)).toBe(model.pick.last);
    const at = model.pick.pointOf(2030).x;
    expect(model.pick.yearAt(at)).toBe(2030);
    // left to right, the years only go up
    let last = model.pick.first;
    for (let px = 0; px <= 320; px += 4) {
      const year = model.pick.yearAt(px);
      expect(year).toBeGreaterThanOrEqual(last);
      last = year;
    }
  });

  it("puts this year on today's own point, another year in its middle on the curve", () => {
    expect(model.pick.pointOf(2027)).toEqual(model.today);
    const p = model.pick.pointOf(2030);
    expect(p.x).toBeGreaterThan(model.today.x);
    expect(p.y).toBeGreaterThan(0);
    expect(p.y).toBeLessThan(model.base);
  });

  it("names each year's phase by today's rule, and this year exactly as today", () => {
    expect(phaseForYear(window, 2027)).toBe("peak");
    expect(phaseForYear(window, 2020)).toBe("young");
    expect(phaseForYear(window, 2050)).toBe("past");
    expect(phaseForYear({ ...window, from: null } as unknown as DrinkSummary, 2027)).toBeNull();
  });

  it("keeps a year to the range", () => {
    expect(keepYear(1990, model.pick)).toBe(model.pick.first);
    expect(keepYear(2100, model.pick)).toBe(model.pick.last);
    expect(keepYear(2029.4, model.pick)).toBe(2029);
  });

  it("ticks once per year a finger passes, never twice for the same one", () => {
    const scrub = new YearScrub(2027);
    const ticks: number[] = [];
    const from = model.pick.pointOf(2027).x;
    const to = model.pick.pointOf(2031).x;
    for (let px = from; px <= to; px += 1) {
      const year = scrub.to(model.pick, px);
      if (year !== null) ticks.push(year);
    }
    expect(ticks).toEqual([2028, 2029, 2030, 2031]);
    // back over the same spot: nothing new
    expect(scrub.to(model.pick, to)).toBeNull();
    // chosen with a button meanwhile: the finger on that year is no change
    scrub.set(2025);
    expect(scrub.to(model.pick, model.pick.pointOf(2025).x)).toBeNull();
  });
});
