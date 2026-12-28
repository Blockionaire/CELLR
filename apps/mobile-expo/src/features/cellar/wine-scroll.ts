/**
 * How a wine's page answers its scroll, in numbers, apart from React Native so it runs under Node: the stage with the
 * bottle shrinks from its floor and fades as it goes up with the page, and the wine's name, once its own line has gone under the
 * floating buttons, rises into the bar between them, as a title does in Apple's own apps. Every range is clamped, so
 * nothing moves past its ends, and nothing moves at rest: these follow the finger only.
 */

/** The stage's height on the page, the web's h-[21rem]. */
export const STAGE_HEIGHT = 336;

/**
 * Where the page's content starts, from the top of the screen. The stage reaches up under the floating buttons (`bar`);
 * with an offline line under those (`line`: how far below them it reaches) it starts below that, `lift` being how far the
 * stage is pulled up over its start.
 */
export const pageTop = (
  { inset, gutter, bar, lift }: { inset: number; gutter: number; bar: number; lift: number },
  line: number,
): number => inset + (line > 0 ? bar + line + lift : gutter);

/** How small the bottle gets by the time its stage has gone under the top. */
export const STAGE_SHRUNK = 0.72;

/** Over how many points the name rises into the bar, once its own line has reached the bar. */
export const TITLE_RISE = 24;

export interface Range {
  inputRange: number[];
  outputRange: number[];
  extrapolate: "clamp";
}

const clamp = (inputRange: number[], outputRange: number[]): Range => ({
  inputRange,
  outputRange,
  extrapolate: "clamp",
});

/**
 * The stage, `height` points tall, as the page scrolls up by `y`: its scale (from its floor, so the bottle keeps
 * standing) and how much of it shows. It goes up with the page, never slower: held back, it would slide behind the
 * report row and the name under it (by 0.4 of the scroll, up to 134 points, before 1.68.3). Both are done by the time
 * the page has scrolled the stage's own height.
 */
export function stageScroll(height: number) {
  const gone = Math.max(1, height);
  return {
    scale: clamp([0, gone], [1, STAGE_SHRUNK]),
    // it shows fully while most of it is on the page, then fades, and is gone before its floor reaches the top
    shows: clamp([0, gone * 0.4, gone * 0.8], [1, 1, 0]),
  };
}

/**
 * The name in the bar: where it stands (0 in place, `slot` points below its place, clipped out of sight) for a page
 * scrolled by `y`. It starts to rise when the bottom of the name's own line (`nameBottom`, from the top of the page's
 * content) reaches the bottom of the bar (`barBottom`, from the top of the screen), and is in place TITLE_RISE later.
 * Under Reduce Motion it does not glide: it is there or not, at the same point.
 */
export function titleRise(nameBottom: number, barBottom: number, slot: number, reduced: boolean) {
  const start = Math.max(0, nameBottom - barBottom);
  const end = start + (reduced ? 0.5 : TITLE_RISE);
  return clamp([start, end], [slot, 0]);
}

/** The bottle on the stage, in points: the web's h-[17.5rem] w-[12rem]. A card's picture flies to it (ui/flight.tsx). */
export const STAGE_BOTTLE = { width: 192, height: 280 } as const;
