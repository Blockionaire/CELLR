import type { Orbit } from "./camera";

/**
 * THE CAMERA'S OWN MOVEMENT, as plain numbers: swinging in from straight in front when the view opens, and back to
 * the starting view on "Front view". Not under Reduce Motion: the camera is then simply there. (A bottle taken out of
 * the rack moves by showcase.ts.)
 */

/** Fast at first, settling softly. */
export const easeOut = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

export const SWING_SECONDS = 0.7;

export interface Tween<T> {
  from: T;
  to: T;
  elapsed: number;
  duration: number;
}

export const tween = <T>(from: T, to: T, duration: number): Tween<T> => ({
  from,
  to,
  elapsed: 0,
  duration,
});

/** The tween `dt` seconds further on, and whether it has finished. */
export function advance<T>(t: Tween<T>, dt: number): { tween: Tween<T>; done: boolean } {
  const elapsed = Math.min(t.duration, t.elapsed + Math.max(0, dt));
  return { tween: { ...t, elapsed }, done: elapsed >= t.duration };
}

export const progress = (t: Tween<unknown>): number =>
  t.duration <= 0 ? 1 : easeOut(t.elapsed / t.duration);

const mix = (a: number, b: number, p: number) => a + (b - a) * p;

export function orbitAt(t: Tween<Orbit>): Orbit {
  const p = progress(t);
  return {
    azimuth: mix(t.from.azimuth, t.to.azimuth, p),
    elevation: mix(t.from.elevation, t.to.elevation, p),
    distance: mix(t.from.distance, t.to.distance, p),
    target: [
      mix(t.from.target[0], t.to.target[0], p),
      mix(t.from.target[1], t.to.target[1], p),
      mix(t.from.target[2], t.to.target[2], p),
    ],
  };
}
