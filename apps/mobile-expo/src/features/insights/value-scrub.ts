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
