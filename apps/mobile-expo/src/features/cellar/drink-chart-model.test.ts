import type { DrinkSummary } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { chartModel, H, W } from "./drink-chart-model";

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
