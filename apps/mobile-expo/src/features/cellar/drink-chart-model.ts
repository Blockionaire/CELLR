import {
  chartYears,
  drinkQuality,
  phaseInYear,
  stretchYears,
  windowStretches,
  yearFraction,
  yearSpan,
  type DrinkPhase,
  type DrinkSummary,
} from "@cellr/domain";

/**
 * THE DRINKING-WINDOW CHART AS NUMBERS, by the web's drawing (apps/web/src/features/cellar/drink-chart.tsx): a
 * 320 × 100 drawing of how good the wine is over the years, its three stretches behind the curve, today marked on it,
 * a dot where each bottle was opened, "At its best" written in the peak stretch when there is room, and the years
 * under the axis. Plain TypeScript, so drink-chart-model.test.ts checks it without a phone; drink-chart.tsx draws it,
 * scaled to the width it gets.
 */

export const W = 320;
export const H = 100;
const PAD = 12;
const TOP = 8;
const SPAN = 80;
export const BASE = 92;
/** Closest two year labels may sit, in drawing units, before one has to give way. */
const LABEL_GAP = 46;

/** A smooth cubic path through the points (Catmull-Rom), so the curve has no corners. */
function smooth(points: readonly (readonly [number, number])[], sx: number, sy: number): string {
  const f = (n: number) => n.toFixed(1);
  const p = points.map(([a, b]) => [a * sx, b * sy] as const);
  const first = p[0]!;
  let d = `M${f(first[0])},${f(first[1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] ?? p[i]!;
    const p1 = p[i]!;
    const p2 = p[i + 1]!;
    const p3 = p[i + 2] ?? p2;
    d +=
      ` C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)}` +
      ` ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)}` +
      ` ${f(p2[0])},${f(p2[1])}`;
  }
  return d;
}

export interface ChartModel {
  from: number;
  until: number;
  bestFrom: number;
  bestUntil: number;
  /** The curve and the area under it, as SVG paths in points of a `width` × `height` box. */
  line: string;
  area: string;
  /** The tinted stretches behind the curve, as x and width in points. */
  bands: { kind: "opening" | "best" | "ready"; x: number; width: number }[];
  /** The axis and today's line, in points. */
  base: number;
  today: { x: number; y: number };
  /** Where the word "Today" sits above the chart, as a fraction of the width (kept off the edges). */
  todayLabel: number;
  /** Where "At its best" is written (x in points), or null when the stretch has no room for it. */
  peakLabel: number | null;
  /** A dot per opened bottle, in points. */
  marks: { x: number; y: number }[];
  /** Years under the axis, x in points; `merged` when the window's ends are one label ("2024–2026"). */
  years: { label: string; x: number }[];
  /** The stretches in years, for the legend. */
  legend: { opening: string; best: string; ready: string };
  /** For choosing a year on the chart (the web's DrinkSheet): the years there are, and where each one is. */
  pick: YearPick;
}

/** The whole years a chart lets one choose, and where they are on it, in points. */
export interface YearPick {
  first: number;
  last: number;
  thisYear: number;
  /** The year under a finger `px` points from the chart's left edge, kept to first…last. */
  yearAt: (px: number) => number;
  /** A chosen year's point on the curve: today itself for this year, the middle of any other year. */
  pointOf: (year: number) => { x: number; y: number };
}

/** Where a chosen year sits on the chart: today itself for this year, the middle of any other year (the web's). */
const yearPoint = (year: number, thisYear: number, today: number) =>
  year === thisYear ? today : year + 0.5;

/** Where today falls in a window, as a calendar year with a fraction. */
const todayOf = (drink: DrinkSummary & { from: number; until: number; position: number }) =>
  drink.from + drink.position * Math.max(1, drink.until - drink.from);

/**
 * The phase in a chosen year, by the same rule as today's; this year is today's own phase, so the two never disagree
 * (the web's phaseForYear). Null without a window.
 */
export function phaseForYear(drink: DrinkSummary, year: number): DrinkPhase | null {
  if (drink.from === null || drink.until === null || drink.position === null) return null;
  const today = todayOf({
    ...drink,
    from: drink.from,
    until: drink.until,
    position: drink.position,
  });
  return year === Math.floor(today)
    ? drink.phase
    : phaseInYear(yearPoint(year, Math.floor(today), today), drink.from, drink.until);
}

/** The years a chart of this window lets one choose (the web's chartYearRange), or null without a window. */
export function chartYearRange(
  drink: DrinkSummary,
  year: number | null,
): { first: number; last: number; thisYear: number } | null {
  if (drink.from === null || drink.until === null || drink.position === null) return null;
  const { start, end } = chartYears(year, drink.from, drink.until);
  const today = todayOf({
    ...drink,
    from: drink.from,
    until: drink.until,
    position: drink.position,
  });
  return { first: start, last: end - 1, thisYear: Math.floor(today) };
}

/** A year kept to the years there are. */
export const keepYear = (year: number, pick: { first: number; last: number }) =>
  Math.min(pick.last, Math.max(pick.first, Math.round(year)));

/** The chart of a wine's window in a box `width` × `height` points, or null without a window. */
export function chartModel(
  drink: DrinkSummary,
  year: number | null,
  opened: readonly { openedAt: string | null }[],
  width: number,
  height: number,
): ChartModel | null {
  if (drink.from === null || drink.until === null || drink.position === null) return null;
  const { from, until } = drink;
  const sx = width / W;
  const sy = height / H;
  const today = from + drink.position * Math.max(1, until - from);
  const { start, end } = chartYears(year, from, until);
  const x = (v: number) => PAD + ((v - start) / (end - start)) * (W - 2 * PAD);
  const y = (q: number) => TOP + (1 - q) * SPAN;

  const points = Array.from({ length: 49 }, (_, i): [number, number] => {
    const v = start + ((end - start) * i) / 48;
    return [x(v), y(drinkQuality(v, from, until))];
  });
  const line = smooth(points, sx, sy);
  const area = `${line} L${(x(end) * sx).toFixed(1)},${(BASE * sy).toFixed(1)} L${(x(start) * sx).toFixed(1)},${(BASE * sy).toFixed(1)} Z`;

  const stretches = windowStretches(from, until);
  // in words: whole years inside the window, never backwards (stretchYears)
  const spans = stretchYears(from, until);
  const [bestFrom, bestUntil] = spans.best;
  const band = (kind: "opening" | "best" | "ready") => {
    const [a, b] = stretches[kind];
    return { kind, x: x(a) * sx, width: Math.max(0, x(b) - x(a)) * sx };
  };

  const todayV = Math.min(end, Math.max(start, today));
  const todayX = x(todayV);
  const todayY = y(drinkQuality(todayV, from, until));

  // "At its best": the middle of the peak stretch, or beside today's line when it crosses the stretch.
  const bandA = x(stretches.best[0]);
  const bandB = x(stretches.best[1]);
  const room = 0.19 * W;
  let peakLabel: number | null = null;
  if (todayX < bandA - 4 || todayX > bandB + 4) {
    if (bandB - bandA >= room) peakLabel = (bandA + bandB) / 2;
  } else {
    const [a0, a1, b0, b1] = [bandA, todayX - 8, todayX + 8, bandB];
    const [from0, to0] = a1 - a0 >= b1 - b0 ? [a0, a1] : [b0, b1];
    if (to0 - from0 >= room) peakLabel = (from0 + to0) / 2;
  }

  // The window's two ends always, the chart's two ends when there is room.
  const merged = x(until) - x(from) < LABEL_GAP;
  const years: { label: string; x: number }[] = merged
    ? [{ label: `${from}–${until}`, x: (x(from) + x(until)) / 2 }]
    : [
        { label: String(from), x: x(from) },
        { label: String(until), x: x(until) },
      ];
  if (x(from) - x(start) >= LABEL_GAP) years.unshift({ label: String(start), x: x(start) });
  if (x(end) - x(until) >= LABEL_GAP) years.push({ label: String(end), x: x(end) });

  const marks = opened.flatMap((o) => {
    if (!o.openedAt) return [];
    const v = Math.min(end, Math.max(start, yearFraction(o.openedAt)));
    return [{ x: x(v) * sx, y: y(drinkQuality(v, from, until)) * sy }];
  });

  const thisYear = Math.floor(today);
  const range = { first: start, last: end - 1 };
  const pick: YearPick = {
    ...range,
    thisYear,
    yearAt: (px) => {
      const u = px / sx;
      return keepYear(Math.floor(start + ((u - PAD) / (W - 2 * PAD)) * (end - start)), range);
    },
    pointOf: (chosen) => {
      const v = Math.min(end, Math.max(start, yearPoint(chosen, thisYear, today)));
      return { x: x(v) * sx, y: y(drinkQuality(v, from, until)) * sy };
    },
  };

  return {
    from,
    until,
    bestFrom,
    bestUntil,
    line,
    area,
    bands: [band("opening"), band("best"), band("ready")],
    base: BASE * sy,
    today: { x: todayX * sx, y: todayY * sy },
    todayLabel: Math.min(0.9, Math.max(0.1, todayX / W)),
    peakLabel: peakLabel === null ? null : peakLabel * sx,
    marks,
    years: years.map((l) => ({ label: l.label, x: l.x * sx })),
    legend: {
      opening: yearSpan(spans.opening),
      best: yearSpan(spans.best),
      ready: yearSpan(spans.ready),
    },
    pick,
  };
}

/**
 * A finger moving through the years on the chart: `to` gives the year under it only when that is another year than
 * the one chosen, so the sheet changes, and the phone ticks, once per year and never twice for the same one.
 */
export class YearScrub {
  constructor(private chosen: number) {}

  /** The year now chosen (also when it was chosen another way: the buttons). */
  set(year: number): void {
    this.chosen = year;
  }

  to(pick: YearPick, px: number): number | null {
    const year = pick.yearAt(px);
    if (year === this.chosen) return null;
    this.chosen = year;
    return year;
  }
}
