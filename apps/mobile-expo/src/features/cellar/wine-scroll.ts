/**
 * How a wine's page answers its scroll, in numbers, apart from React Native so it runs under Node: the stage with the
 * bottle shrinks and slips under the top as the page goes up, and the wine's name, once its own line has gone under the
 * floating buttons, rises into the bar between them, as a title does in Apple's own apps. Every range is clamped, so
 * nothing moves past its ends, and nothing moves at rest: these follow the finger only.
 */

/** The stage's height on the page, the web's h-[21rem]. */
export const STAGE_HEIGHT = 336;

/** How small the bottle gets by the time its stage has gone under the top. */
export const STAGE_SHRUNK = 0.72;

/** How much slower than the page the stage goes up (it lingers under the top a little, then is gone). */
export const STAGE_LINGER = 0.4;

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
 * standing), how far it moves down against the scroll, and how much of it shows. All three are done by the time the
 * page has scrolled the stage's own height.
 */
export function stageScroll(height: number) {
  const gone = Math.max(1, height);
  return {
    scale: clamp([0, gone], [1, STAGE_SHRUNK]),
    // it moves up STAGE_LINGER slower than the page: down by that share of the scroll
    lift: clamp([0, gone], [0, gone * STAGE_LINGER]),
    // it fades only in its second half, when it is mostly under the top already
    shows: clamp([0, gone * 0.5, gone], [1, 1, 0]),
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
