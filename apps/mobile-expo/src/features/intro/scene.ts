import { drinkQuality, windowStretches, type WineType } from "@cellr/domain";

/**
 * THE INTRODUCTION'S DRAWING AS NUMBERS, apart from React Native, so scene.test.ts checks it under Node (scene-view.tsx
 * draws it). One bottle goes through all three pages, and the finger carries it: it comes out of its spot in the rack,
 * stands large while its label is scanned, and then stands under its own drinking window at the moment it is at its
 * best. Everything hangs on one number, how far the pages have been swiped (0, 1 and 2 are the pages at rest), so
 * swiping back plays it backwards and nothing runs when the finger is still.
 *
 * Places are in units of a SCENE of 320 × 320, which the view scales to the phone.
 */
export const SCENE = 320;

export const PAGES = ["rack", "scan", "window"] as const;
export type IntroPage = (typeof PAGES)[number];
export const LAST = PAGES.length - 1;

/** The page a swipe has reached: the nearest one, never outside the three. */
export function pageAt(x: number, width: number): number {
  if (!(width > 0)) return 0;
  return Math.min(LAST, Math.max(0, Math.round(x / width)));
}

/** A value along the swipe: `values[i]` at page position `stops[i]`, straight in between and held at the ends. */
export interface Track {
  stops: readonly number[];
  values: readonly number[];
}
const track = (stops: readonly number[], values: readonly number[]): Track => ({ stops, values });

// --- the rack ---------------------------------------------------------------------------------------------------

const R = "red";
const W = "white";
const O = "rose";
const S = "sparkling";
/** The rack's shelves from the top; null is a free spot. */
export const RACK: readonly (readonly (WineType | null)[])[] = [
  [R, W, R, null, S],
  [W, R, R, O, R],
  [null, R, W, R, W],
  [R, S, null, R, O],
];
/** The bottle that comes along. */
export const PICKED = { row: 1, col: 2 } as const;

export const SPOT = 46;
const PITCH = 56;
const SHELF = 68;
const LEFT = (SCENE - 5 * PITCH) / 2;
const TOP = (SCENE - RACK.length * SHELF) / 2;
/** The top left of a spot. */
export const spotAt = (row: number, col: number) => ({
  x: LEFT + col * PITCH + (PITCH - SPOT) / 2,
  y: TOP + row * SHELF + 6,
});
/** The board under a shelf. */
export const boardAt = (row: number) => ({ x: LEFT, y: TOP + row * SHELF + 58, width: 5 * PITCH });
/** A flat bottle's height in its spot, as in the app's own racks (features/places/spot-map.tsx). */
export const FLAT = 36;

/** The bottles settle in one after another, along the diagonal: each one's part of the arrival. */
export const ARRIVAL_MS = 900;
/**
 * The small bounce is in the points themselves: the native side knows no easing inside an interpolation. `y` is in
 * units.
 */
export function settleOf(row: number, col: number): { opacity: Track; y: Track } {
  const from = ((row + col) / (RACK.length - 1 + 4)) * 0.6;
  return {
    opacity: track([from, from + 0.12], [0, 1]),
    y: track([from, from + 0.22, from + 0.31, from + 0.4], [-28, 2, -1, 0]),
  };
}

/** The rack stays behind as its bottle leaves: smaller, to the left, gone before the label is scanned. */
export const rack = {
  opacity: track([0, 0.2, 0.7], [1, 1, 0]),
  scale: track([0, 1], [1, 0.84]),
  x: track([0, 1], [0, -70]),
  /** The flat bottle in the picked spot makes way for the drawn one. */
  picked: track([0, 0.12], [1, 0]),
};

// --- the bottle -------------------------------------------------------------------------------------------------

/** The bottle at its largest, while its label is scanned. */
export const BOTTLE = 264;
const MIDDLE = SCENE / 2;
const spot = spotAt(PICKED.row, PICKED.col);

// --- when to open it --------------------------------------------------------------------------------------------

/** A wine made up for the drawing: a window of ten years, seen from five before to five after. */
const FROM = 0;
const UNTIL = 10;
const START = -5;
const END = 15;
/** The middle of "at its best". */
const [BEST_FROM, BEST_UNTIL] = windowStretches(FROM, UNTIL).best;
export const BEST = (BEST_FROM + BEST_UNTIL) / 2;
export const CHART = { left: 14, right: SCENE - 14, top: 44, base: 146 } as const;

const chartX = (year: number) =>
  CHART.left + ((year - START) / (END - START)) * (CHART.right - CHART.left);
const chartY = (year: number) =>
  CHART.base - drinkQuality(year, FROM, UNTIL) * (CHART.base - CHART.top);
export const onCurve = (year: number) => ({ x: chartX(year), y: chartY(year) });

/** The curve of the app's own drinking windows (the domain's), as an SVG path; `area` closes it along the axis. */
export function curve(): { line: string; area: string; best: { x: number; width: number } } {
  const steps = 60;
  const points = Array.from({ length: steps + 1 }, (_, i) =>
    onCurve(START + ((END - START) * i) / steps),
  );
  const line = points
    .map(({ x, y }, i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join("");
  return {
    line,
    area: `${line}L${CHART.right} ${CHART.base}L${CHART.left} ${CHART.base}Z`,
    best: { x: chartX(BEST_FROM), width: chartX(BEST_UNTIL) - chartX(BEST_FROM) },
  };
}

/** The mark that climbs the curve under the finger, and stops where the wine is at its best. */
const CLIMB = Array.from({ length: 13 }, (_, i) => i / 12);
const climbed = CLIMB.map((part) => onCurve(START + 1 + (BEST - START - 1) * part));
const climbStops = CLIMB.map((part) => 1.4 + 0.6 * part);
export const mark = {
  opacity: track([1.35, 1.5], [0, 1]),
  x: track(
    climbStops,
    climbed.map((p) => p.x),
  ),
  y: track(
    climbStops,
    climbed.map((p) => p.y),
  ),
};
export const chart = {
  opacity: track([1.25, 1.6], [0, 1]),
  y: track([1.25, 1.9], [18, 0]),
};
/** "At its best", above the mark once it is there. */
export const best = {
  opacity: track([1.82, 1.98], [0, 1]),
  scale: track([1.82, 2], [0.8, 1]),
  x: onCurve(BEST).x,
};

/** The bottle on its way: the middle of it from the scene's middle, its size against BOTTLE, and its lean. */
export const bottle = {
  opacity: track([0, 0.12], [0, 1]),
  x: track([0, 1, 2], [spot.x + SPOT / 2 - MIDDLE, 0, best.x - MIDDLE]),
  // up out of its spot first, then to the middle; at the end its foot stands on the scene's floor
  y: track(
    [0, 0.4, 1, 2],
    [
      spot.y + SPOT / 2 - MIDDLE,
      spot.y + SPOT / 2 - MIDDLE - 14,
      0,
      SCENE - 4 - (BOTTLE * 0.58) / 2 - MIDDLE,
    ],
  ),
  scale: track([0, 0.4, 1, 2], [FLAT / BOTTLE, 0.42, 1, 0.58]),
  degrees: track([0, 0.4, 1, 1.5, 2], [0, -9, 0, 5, 0]),
};

// --- the label --------------------------------------------------------------------------------------------------

/** The middle of the drawn bottle's label, from the scene's top, with the bottle at its largest. */
export const LABEL_Y = MIDDLE + BOTTLE * (226 / 320 - 0.5);
/** The frame that closes in on the label, and the light that passes down it. */
export const FRAME = 112;
export const frame = {
  opacity: track([0.5, 0.85, 1.12, 1.45], [0, 1, 1, 0]),
  scale: track([0.5, 1, 1.45], [1.6, 1, 1.35]),
  light: track([0.6, 0.98], [-FRAME / 2 + 6, FRAME / 2 - 6]),
  lightOpacity: track([0.58, 0.66, 0.92, 1], [0, 1, 1, 0]),
};
/** What was read: a small card whose lines are written as the light passes. No words in it: nothing to translate. */
export const READ = { x: 226, y: 92, width: 84 } as const;
export const read = {
  opacity: track([0.7, 0.9, 1.1, 1.4], [0, 1, 1, 0]),
  x: track([0.7, 1, 1.4], [22, 0, 16]),
  lines: [
    { part: 1, write: track([0.74, 0.88], [0, 1]) },
    { part: 0.7, write: track([0.8, 0.94], [0, 1]) },
    { part: 0.45, write: track([0.86, 1], [0, 1]) },
  ],
};

// --- the dots --------------------------------------------------------------------------------------------------

export const DOT = { size: 8, gap: 10 } as const;
/** The gold dot goes along with the finger and stretches on its way. */
export const dot = {
  x: track([0, LAST], [0, LAST * (DOT.size + DOT.gap)]),
  stretch: track([0, 0.5, 1, 1.5, 2], [1, 2.2, 1, 2.2, 1]),
};

// --- the room ---------------------------------------------------------------------------------------------------

/** Below this the drawing is too small to say anything, and the words have the page to themselves. */
const LEAST = 0.45;
const MOST = 1.25;
/**
 * How large the drawing is, in points per unit, in what the words leave free of the page (`words` is the tallest of the
 * three, so that the drawing keeps one size); 0 when there is no room, as at the largest text on a small phone.
 */
export function sceneScale(page: { width: number; height: number }, words: number): number {
  const scale = Math.min(page.width / SCENE, (page.height - words) / SCENE, MOST);
  return scale >= LEAST ? scale : 0;
}

/** Every track, for the test: each one's stops must rise and stay within the pages. */
export const TRACKS: Readonly<Record<string, Track>> = {
  "rack.opacity": rack.opacity,
  "rack.scale": rack.scale,
  "rack.x": rack.x,
  "rack.picked": rack.picked,
  "bottle.opacity": bottle.opacity,
  "bottle.x": bottle.x,
  "bottle.y": bottle.y,
  "bottle.scale": bottle.scale,
  "bottle.degrees": bottle.degrees,
  "frame.opacity": frame.opacity,
  "frame.scale": frame.scale,
  "frame.light": frame.light,
  "frame.lightOpacity": frame.lightOpacity,
  "read.opacity": read.opacity,
  "read.x": read.x,
  "read.line1": read.lines[0]!.write,
  "read.line2": read.lines[1]!.write,
  "read.line3": read.lines[2]!.write,
  "chart.opacity": chart.opacity,
  "chart.y": chart.y,
  "mark.opacity": mark.opacity,
  "mark.x": mark.x,
  "mark.y": mark.y,
  "best.opacity": best.opacity,
  "best.scale": best.scale,
  "dot.x": dot.x,
  "dot.stretch": dot.stretch,
};
