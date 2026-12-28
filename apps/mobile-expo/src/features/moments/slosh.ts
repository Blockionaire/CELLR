/**
 * WINE THAT STAYS LEVEL, WITH A LITTLE WEIGHT BEHIND IT. Shared by the moments (docs/mobile/OPEN-MOMENT.md): the surface
 * of the wine in a glass or a bottle follows the tilt of the phone the way a liquid does: it lags, overshoots once and
 * comes to rest, and when the phone is still nothing moves. Plain TypeScript, so its tests run under Node.
 *
 * The phone's roll comes from the accelerometer (gravity in the screen's plane); the surface, drawn on the screen, has
 * to turn the other way to stay level in the world. A damped spring pulls it there.
 */

/** The most the surface turns on the screen, either way (radians): a glass held further over spills, not drawn here. */
export const MAX_TILT = (28 * Math.PI) / 180;

/** Stiffness and damping of the spring: about two thirds of a second to rest, one soft overshoot. */
export const SLOSH = { stiffness: 46, damping: 7.5 } as const;

/** Below these the surface is at rest: no more frames are needed. */
const REST_ANGLE = 0.002;
const REST_SPEED = 0.004;

/**
 * The phone's roll, in radians, from gravity in g as iOS's accelerometer gives it (x to the right, y up the screen):
 * 0 held upright, positive turned clockwise. Null when the phone lies nearly flat: then there is no "upright" to keep.
 */
export function rollOf(x: number, y: number): number | null {
  if (Math.hypot(x, y) < 0.25) return null;
  return Math.atan2(x, -y);
}

/** Where the surface wants to be on the screen for this roll: turned back by as much, within MAX_TILT. */
export const levelFor = (roll: number | null): number =>
  roll === null ? 0 : Math.max(-MAX_TILT, Math.min(MAX_TILT, -roll));

export interface Slosh {
  /** The surface's turn on the screen now, radians. */
  angle: number;
  speed: number;
}

export const STILL: Slosh = { angle: 0, speed: 0 };

/** Moves the surface on by `dt` seconds towards `target`. Small steps, so a long frame cannot make it fly off. */
export function step(state: Slosh, target: number, dt: number): Slosh {
  let { angle, speed } = state;
  let left = Math.max(0, Math.min(dt, 0.1));
  while (left > 0) {
    const h = Math.min(left, 1 / 120);
    const accel = -SLOSH.stiffness * (angle - target) - SLOSH.damping * speed;
    speed += accel * h;
    angle += speed * h;
    left -= h;
  }
  return { angle: Math.max(-MAX_TILT * 1.2, Math.min(MAX_TILT * 1.2, angle)), speed };
}

/** Whether it has come to rest at `target`: the moment can stop drawing frames for it. */
export const atRest = (state: Slosh, target: number): boolean =>
  Math.abs(state.angle - target) < REST_ANGLE && Math.abs(state.speed) < REST_SPEED;
