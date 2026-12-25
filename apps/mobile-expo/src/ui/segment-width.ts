import { space } from "./tokens";

/**
 * How narrow a choice of a `Segmented` (ui/choice.tsx) may be. By default 120 points: two or three side by side on a
 * phone. A switch of short words (the Cellar's views: grid, list and 3D now, and racks when that view comes) asks for
 * less with `minOptionWidth`, so up to four keep one line on a 375-point iPhone; at large type they go two to a line,
 * never three and one.
 */
export const SEGMENT_MIN = 120;

/** A narrow choice at the standard type size: "Rekken", the longest of the Cellar's views, with 8 points each side. */
export const NARROW_SEGMENT_MIN = 64;

/**
 * The minimum width of each of `count` narrow choices in a row `rowWidth` points wide (the switch's track, its own
 * padding included), at the system's text size `fontScale`. It grows with the type; when the choices no longer fit
 * on one line it is just over a third of the track, so they wrap two to a line.
 */
export function narrowSegmentMin(count: number, rowWidth: number, fontScale: number): number {
  const inner = rowWidth - 2 * space.xs;
  const min = Math.ceil(NARROW_SEGMENT_MIN * Math.max(1, fontScale));
  if (count * min <= inner) return min;
  const perLine = Math.ceil(count / 2);
  return Math.max(min, Math.floor(inner / (perLine + 1)) + 1);
}

/** How many choices of `min` points the track lays out on its first line (Yoga's wrapping, for the tests). */
export function segmentsPerLine(count: number, rowWidth: number, min: number): number {
  const inner = rowWidth - 2 * space.xs;
  return Math.max(1, Math.min(count, Math.floor(inner / min)));
}
