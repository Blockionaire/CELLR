/**
 * HOW HOME MOVES, as numbers and rules apart from React Native, so tonight-motion.test.ts checks them under Node:
 * the Tonight card's bottle (tonight.tsx) and the shelves that stop at each bottle (home-screen.tsx).
 */

/** The web's `ds-panel-in`: another suggestion's words slide in from 6 points below. */
export const WORDS_FROM = 6;
/** The web's `pick-bottle-in`: another bottle comes down from 10 points above and 2° aslant, pivoting on its foot. */
export const BOTTLE_FROM = { y: -10, degrees: -2 } as const;
/** The web's `--ease-spring` (globals.css), which it was sampled from: a little past, then still. */
export const SET_DOWN = { stiffness: 300, damping: 26, mass: 1 } as const;
/** When that spring first touches the floor: the moment the hand feels it. */
export const TOUCHDOWN_MS = 160;

/**
 * One step beyond the web: the bottle leans a little as the page scrolls, as a bottle on a tray would, and stands
 * straight again when the page is back at its top. Points scrolled, and the lean in degrees for each; held at the
 * ends, so it never goes further. By then the card is off the screen.
 */
export const LEAN = { scrolled: [-120, 0, 320], degrees: [1.2, 0, -2.4] } as const;

export type Entrance = "fade" | "setDown" | "still";

/**
 * How a bottle comes onto the card. The first time this visit shows it, it fades in, and never again on coming back
 * to Home (the web's `entered`, hero-art.tsx); one that "Something else" brings is set down each time; under Reduce
 * Motion it is simply there. Only the ids of wines, in memory: gone when the app closes and at
 * sign-out (wipe.ts).
 */
export class Entrances {
  private readonly shown = new Set<string>();

  /** Whether this bottle has been on the card before. */
  seen(id: string): boolean {
    return this.shown.has(id);
  }

  /** The bottle is on the card now: how it gets there. */
  arrive(id: string, { turned, reduced }: { turned: boolean; reduced: boolean }): Entrance {
    const first = !this.shown.has(id);
    this.shown.add(id);
    if (reduced) return "still";
    if (turned) return "setDown";
    return first ? "fade" : "still";
  }

  /** The next person's bottles are all new. */
  clear(): void {
    this.shown.clear();
  }
}

/** The bottles this visit has shown on the card: coming back to Home, none of them makes its entrance again. */
export const entrances = new Entrances();

/**
 * Which suggestions' bottles are drawn (only the current one to be seen): those shown so far and the next, so that
 * "Something else" sets down a bottle whose picture is already there.
 */
export function drawnPicks(turn: number, count: number): number[] {
  return Array.from({ length: Math.min(count, turn + 2) }, (_, i) => i);
}

/**
 * The height the words get: that of the longest suggestion (as measured so far) and at least `least`, so that
 * "Something else" changes the words and moves nothing under the finger.
 */
export function wordsHeight(
  heights: Readonly<Record<string, number>>,
  ids: readonly string[],
  least: number,
): number {
  return Math.max(least, ...ids.map((id) => heights[id] ?? 0));
}

/**
 * Where a shelf of `count` items `width` wide with `gap` between them comes to rest: with an item in line with the
 * page. The end of the shelf is a stop as well (React Native adds it), so its last item is never left cut off.
 */
export function shelfStops(count: number, width: number, gap: number): number[] {
  return Array.from({ length: count }, (_, i) => i * (width + gap));
}
