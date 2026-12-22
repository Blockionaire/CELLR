import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BarList } from "./bar-list";
import { ChartFrame } from "./chart-frame";
import { ColumnChart } from "./column-chart";
import { DrinkWindow, phaseOf } from "./drink-window";
import { LineChart } from "./line-chart";
import { niceScale } from "./scale";
import { SegmentedBar } from "./segmented-bar";
import { Sparkline } from "./sparkline";
import { TasteRadar } from "./taste-radar";

/**
 * The chart kit of Design System 2.0, as the server draws it. Every chart says its values in words: a picture may
 * add to that, never replace it.
 */
const ROWS = [
  { key: "a", label: "Bordeaux", value: 28 },
  { key: "b", label: "Rioja", value: 14 },
];

describe("niceScale", () => {
  it("writes ticks a person would say", () => {
    expect(niceScale(3120, 4105).ticks).toEqual([3000, 3500, 4000, 4500]);
    expect(niceScale(3, 18).ticks).toEqual([0, 10, 20]);
    expect(niceScale(0.2, 0.55).ticks).toEqual([0, 0.5, 1]);
  });

  it("starts at zero unless every value is far from it", () => {
    expect(niceScale(40, 90).base).toBe(0);
    expect(niceScale(80, 90).base).toBe(80);
  });

  it("never hides a value above the top tick or below the base", () => {
    for (const [low, high] of [
      [1, 1],
      [0, 0],
      [7, 993],
      [2808, 4105],
      [-5, 12],
    ] as const) {
      const { base, top, ticks } = niceScale(low, high);
      expect(base).toBeLessThanOrEqual(Math.min(low, 0) < 0 ? low : base);
      expect(base).toBeLessThanOrEqual(low);
      expect(top).toBeGreaterThanOrEqual(high);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks.at(-1)).toBe(top);
    }
  });
});

describe("ChartFrame", () => {
  const html = renderToStaticMarkup(
    <ChartFrame
      title="Regions"
      readout="Bordeaux: 28 bottles"
      tableLabel="Table"
      table={{
        caption: "Bottles per region",
        columns: ["Region", "Bottles"],
        rows: [["Bordeaux", 28]],
      }}
    >
      <BarList label="Bottles per region" rows={ROWS} />
    </ChartFrame>,
  );

  it("has a heading, a spoken readout and the same data as a table, one button away", () => {
    expect(html).toContain("<h3");
    expect(html).toMatch(/<p aria-live="polite"[^>]*>Bordeaux: 28 bottles/);
    const button = /<button[^>]*aria-expanded="false"[^>]*>/.exec(html)![0];
    const id = /aria-controls="([^"]+)"/.exec(button)![1]!;
    expect(html).toMatch(new RegExp(`<div id="${id}" hidden=""`));
    expect(html).toContain("<caption");
    expect(html).toContain("Bottles per region");
    expect(html).toMatch(/<th[^>]*>Region/);
  });
});

describe("BarList, SegmentedBar, ColumnChart", () => {
  it("a ranking is a named list with its numbers written out", () => {
    const html = renderToStaticMarkup(<BarList label="Bottles per region" rows={ROWS} />);
    expect(html).toMatch(/^<ul aria-label="Bottles per region"/);
    expect(html).toContain("Bordeaux");
    expect(html).toContain("28");
    expect(html).not.toContain("<button");
  });

  it("rows become buttons only when choosing one does something", () => {
    const html = renderToStaticMarkup(
      <BarList label="x" rows={ROWS} selected="a" onSelect={() => {}} />,
    );
    const buttons = html.match(/<button[^>]*>/g)!;
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toContain('aria-pressed="true"');
    expect(buttons[1]).toContain('aria-pressed="false"');
  });

  it("parts of a whole: the bar is decoration, the legend carries names, numbers and shares", () => {
    const html = renderToStaticMarkup(
      <SegmentedBar
        label="Phases"
        formatShare={(s) => `${Math.round(s * 100)}%`}
        segments={[
          { key: "ready", label: "Drink now", value: 30, fill: "bg-ready" },
          { key: "peak", label: "At its best", value: 10, fill: "bg-peak" },
        ]}
      />,
    );
    expect(html).toMatch(/<div aria-hidden="true" class="flex h-8/);
    expect(html).toContain('<ul aria-label="Phases"');
    for (const word of ["Drink now", "30", "75%", "At its best", "10", "25%"])
      expect(html).toContain(word);
  });

  it("every column is a button that says its own value", () => {
    const html = renderToStaticMarkup(
      <ColumnChart
        label="Vintages"
        columns={ROWS}
        describe={(c) => `${c.label}: ${c.value} bottles`}
        selected="b"
        onSelect={() => {}}
      />,
    );
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Bordeaux: 28 bottles"');
    expect(html).toMatch(
      /aria-label="Rioja: 14 bottles" aria-pressed="true"|aria-pressed="true"[^>]*aria-label="Rioja: 14 bottles"/,
    );
    // one tab stop for the whole chart
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
  });
});

describe("LineChart", () => {
  const html = renderToStaticMarkup(
    <LineChart
      label="Value per month"
      points={[
        { key: "jan", label: "January", value: 3120 },
        { key: "feb", label: "February", value: 4105 },
      ]}
      format={(v) => `€ ${v}`}
      selected={0}
    />,
  );

  it("is a slider over its points for a keyboard, and speaks the point in view", () => {
    const plot = /<div role="slider"[^>]*>/.exec(html)![0];
    expect(plot).toContain('tabindex="0"');
    expect(plot).toContain('aria-valuemax="1"');
    expect(plot).toContain('aria-valuenow="0"');
    expect(plot).toContain('aria-valuetext="January: € 3120"');
  });

  it("has round ticks", () => {
    for (const tick of ["€ 3000", "€ 3500", "€ 4000", "€ 4500"]) expect(html).toContain(tick);
  });

  it("draws nothing for no data rather than an empty axis", () => {
    expect(renderToStaticMarkup(<LineChart label="x" points={[]} format={String} />)).toBe("");
  });
});

describe("DrinkWindow", () => {
  const phases = [
    { key: "young", label: "Still young", from: 2021, to: 2024, fill: "bg-young" },
    { key: "ready", label: "Drink now", from: 2025, to: 2030, fill: "bg-ready" },
  ];

  it("knows the phase of a year, and that a year can lie outside the window", () => {
    expect(phaseOf(phases, 2024)?.key).toBe("young");
    expect(phaseOf(phases, 2025)?.key).toBe("ready");
    expect(phaseOf(phases, 2040)).toBeNull();
  });

  it("is the browser's own slider over the years, speaking year and phase", () => {
    const html = renderToStaticMarkup(
      <DrinkWindow
        label="Year to look at"
        phases={phases}
        now={2026}
        nowLabel="Now"
        year={2027}
        onYearChange={() => {}}
      />,
    );
    const input = /<input[^>]*type="range"[^>]*>/.exec(html)![0];
    expect(input).toContain('min="2021"');
    expect(input).toContain('max="2030"');
    expect(input).toContain('aria-label="Year to look at"');
    expect(input).toContain('aria-valuetext="2027: Drink now"');
  });

  it("marks this year taller than the handle, so the mark shows with the handle on it", () => {
    const html = renderToStaticMarkup(
      <DrinkWindow
        label="Year"
        phases={phases}
        now={2026}
        nowLabel="Now"
        year={2026}
        onYearChange={() => {}}
      />,
    );
    const marker = /<span[^>]*data-testid="drink-window-now"[^>]*>/.exec(html)![0];
    // 36 px (h-9) against a handle of 24 px plus a 2 px ring on each side: about 4 px shows above and below.
    expect(marker).toContain("h-9");
    expect(html).toMatch(/size-6[^"]*ring-2/);
  });

  it("draws no mark for this year when this year lies outside the window", () => {
    const html = renderToStaticMarkup(
      <DrinkWindow
        label="Year"
        phases={phases}
        now={2040}
        nowLabel="Now"
        year={2026}
        onYearChange={() => {}}
      />,
    );
    expect(html).not.toContain("drink-window-now");
  });
});

describe("TasteRadar and Sparkline", () => {
  it("a radar is one picture whose name is every axis in words", () => {
    const html = renderToStaticMarkup(
      <TasteRadar
        label="Taste profile"
        axes={[
          { key: "body", label: "Body", value: 4 },
          { key: "tannin", label: "Tannin", value: 3 },
          { key: "acid", label: "Acidity", value: 2 },
        ]}
        describe={(a) => `${a.label} ${a.value} of 5`}
      />,
    );
    expect(html).toContain('role="img"');
    expect(html).toContain(
      'aria-label="Taste profile. Body 4 of 5, Tannin 3 of 5, Acidity 2 of 5."',
    );
  });

  it("a sparkline is decoration: the tile beside it carries the numbers", () => {
    const html = renderToStaticMarkup(<Sparkline values={[1, 3, 2]} />);
    expect(html).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<Sparkline values={[1]} />)).toBe("");
  });
});
