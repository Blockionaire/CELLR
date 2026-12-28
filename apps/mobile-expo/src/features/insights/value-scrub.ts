/**
 * A finger on the value over time (charts.tsx, ValueLine), as numbers, so it runs under Node: which month lies under
 * it, and when that is another one, so that the phone ticks once for each month and never twice for the same.
 */

/** How far a finger goes sideways, in points, before the chart takes it, and up or down before the page's scroll does. */
export const SLIDE_START = 6;
export const SLIDE_SLANT = 12;

/** The month nearest to `x` points from the chart's left edge; a finger past an end stays at that end. */
export function monthAt(points: readonly { x: number }[], x: number): number {
  let best = 0;
  points.forEach((point, i) => {
    if (Math.abs(point.x - x) < Math.abs(points[best]!.x - x)) best = i;
  });
  return best;
}

/** The month under the finger when it is not the one that is read already, else null. */
export function monthUnder(
  points: readonly { x: number }[],
  x: number,
  read: number,
): number | null {
  if (points.length === 0) return null;
  const month = monthAt(points, x);
  return month === read ? null : month;
}

/**
 * Which month is read: the chosen one by its own name ("2026-10"), wherever it stands after the numbers were read
 * again, else (none chosen yet, or it is no longer among them) the latest.
 */
export function monthRead(points: readonly { key: string }[], chosen: string | null): number {
  const at = points.findIndex((point) => point.key === chosen);
  return at < 0 ? points.length - 1 : at;
}

/**
 * Whether a month's amount says something: its bottles, or some of them, had a value then. None had: nothing is known,
 * which is not the same as worth nothing. A cellar without bottles was worth nothing.
 */
export const valueKnown = (month: { bottles: number; valued: number }): boolean =>
  month.valued > 0 || month.bottles === 0;
