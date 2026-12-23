import {
  chartYears,
  drinkQuality,
  windowStretches,
  yearFraction,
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
}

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
  const bestFrom = Math.round(stretches.best[0]);
  const bestUntil = Math.round(stretches.best[1]);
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
      opening: `${from}–${Math.round(stretches.opening[1])}`,
      best: `${bestFrom}–${bestUntil}`,
      ready: `${Math.round(stretches.ready[0])}–${until}`,
    },
  };
}
