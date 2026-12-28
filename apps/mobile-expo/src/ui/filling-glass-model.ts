import { GLASS } from "./boot-model";
import type { Scheme } from "./theme";

/**
 * THE GLASS THAT FILLS (ui/filling-glass.tsx) in numbers. Plain TypeScript, so its test runs under Node.
 *
 * One turn: the wine is poured in, sways, is drunk again, and the next turn starts from the same empty glass. It comes
 * round because nobody knows how long a wait lasts: a glass that filled once and stood would look like something
 * measured that is done. Everything follows one value from 0 to 1, sampled here, as the native side takes no easing
 * between points.
 */

/** One turn in milliseconds, and what happens when in it. */
export const TURN_MS = 5200;
const POURED = 1900;
const DRUNK_FROM = 3700;
const EMPTY_FROM = 4900;

/** The assets are 600 pixels high and the glass stands `GLASS` points high: points per pixel. */
const UNIT = GLASS / 600;
/** Where the full glass's surface is, from the glass's top: well under the rim, as wine is poured. */
export const SURFACE = 200 * UNIT;
/** How far under that the surface is when the glass is empty: all of it below the lowest of the bowl. */
export const EMPTY = 220 * UNIT;
/**
 * The surface as you see it, a little from above: an ellipse, wider than the bowl, so that its ends are never in the
 * glass and the wine's edge is one soft curve from side to side.
 */
export const OVAL = { width: 52, height: 8 } as const;

/** A wait shorter than this shows no glass at all; then it fades in this fast. */
export const GLASS_AFTER = 300;
export const GLASS_IN = 200;
/** How often a page's glass looks where it is: something that comes above its page moves it without telling it. */
export const GLASS_LOOKS = 200;

/** The wine, and its surface, which catches the light. */
export const WINE: Record<Scheme, { body: string; surface: string }> = {
  light: { body: "#8a2036", surface: "#b8606f" },
  dark: { body: "#8c2a3f", surface: "#b9576a" },
};

/** A slow start and a soft end, both from standstill. */
const ease = (t: number) => t * t * (3 - 2 * t);
/** Starts at once and ends softly: wine that is poured. */
const pour = (t: number) => 1 - (1 - t) ** 2.4;

/** How full the glass is at `ms` in a turn: 0 to 1. */
export function fullAt(ms: number): number {
  if (ms < POURED) return pour(ms / POURED);
  if (ms < DRUNK_FROM) return 1;
  if (ms < EMPTY_FROM) return 1 - ease((ms - DRUNK_FROM) / (EMPTY_FROM - DRUNK_FROM));
  return 0;
}

/** How far the surface is under its full height, in points. */
export const dropAt = (ms: number): number => EMPTY * (1 - fullAt(ms));

/** How much the surface sways: most while it is poured, less and less after, and level in an empty glass. */
function swing(ms: number): number {
  const rise = Math.min(1, ms / 300);
  const calm = 1.6 + 4.4 * Math.exp(-ms / 1500);
  const out = Math.min(1, Math.max(0, (EMPTY_FROM - ms) / 700));
  return rise * calm * out;
}

/** The surface's tilt in degrees. */
export const tiltAt = (ms: number): number => swing(ms) * Math.sin((ms / 1300) * 2 * Math.PI);

const POINTS = 80;
export const STOPS = Array.from({ length: POINTS + 1 }, (_, i) => i / POINTS);
const sampled = (at: (ms: number) => number) => STOPS.map((stop) => at(stop * TURN_MS));

export const DROP = sampled(dropAt);
export const TILT = sampled(tiltAt);

/**
 * Where a page's glass stands, from the top of the room it has: in the middle of the screen, where the launch scene
 * has its own, so that the one goes over in the other and a page that opens another has it in the same place. Never
 * over what is above it.
 */
export function glassTop(roomTop: number, screen: number, clear: number): number {
  return Math.max(clear, Math.round(screen / 2 - roomTop - GLASS / 2));
}

export interface Clock {
  /** From the empty glass, over and over. */
  start(): void;
  stop(): void;
}

/**
 * One clock for every glass on the screen: the page's goes on where the launch scene's is, instead of starting over
 * under it. It stops with the last one, and the next starts empty.
 */
export class Pouring {
  private glasses = 0;

  constructor(private readonly clock: Clock) {}

  /** A glass is there; call what it returns when it is gone. */
  begin(): () => void {
    this.glasses += 1;
    if (this.glasses === 1) this.clock.start();
    let gone = false;
    return () => {
      if (gone) return;
      gone = true;
      this.glasses -= 1;
      if (this.glasses === 0) this.clock.stop();
    };
  }
}
