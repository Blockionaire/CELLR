import type { WineType } from "@cellr/domain";
import { SHAPES, shapeFor } from "../../ui/bottle-shapes";

/**
 * The bottle on a wine's page that a finger can turn (features/cellar/tilt-stage.tsx), as numbers, so they can be
 * tested under Node. A sideways drag turns the bottle about its upright axis, at most TILT_MAX degrees either way:
 * the further the finger goes, the less it turns, so it never stops hard. Let go, it swings back to face the reader,
 * a little past and back. While it turns, light glides over its glass the other way, as a fixed light over a turning
 * bottle would.
 */

/** The most the bottle turns, either way, in degrees. */
export const TILT_MAX = 25;
/** How far the finger goes, in points, for the bottle to turn about three quarters of TILT_MAX. */
export const TILT_REACH = 140;
/** How far a touch must go sideways, in points, before the bottle takes it (a scroll begun on it stays a scroll). */
export const TILT_START = 12;
/** How far a touch may go up or down, in points, before it is left to the page's scroll. */
export const TILT_SLANT = 14;
/** The swing back: quick, a little past, settled within half a second. */
export const SWING_BACK = { speed: 12, bounciness: 9 } as const;
/** The fastest the bottle may swing back, in degrees a second: a flick does not spin it. */
export const SWING_FASTEST = 360;

/** The turn for a finger `dx` points from where the turn started: soft towards TILT_MAX. */
export function tiltOf(dx: number): number {
  return TILT_MAX * Math.tanh(dx / TILT_REACH);
}

/** The finger distance that gives `angle`: tiltOf's inverse, for a bottle caught while it swings. */
export function reachOf(angle: number): number {
  const part = Math.max(-0.98, Math.min(0.98, angle / TILT_MAX));
  return TILT_REACH * Math.atanh(part);
}

/**
 * One turn by one finger. `catch` when the finger takes the bottle: where it stands is not known yet (a swing runs on
 * the native side and reports its angle a moment later), so `at` gives null and the bottle stays where it is. `caught`
 * with that angle, and the finger's translation from then on turns it from there, without a jump: `at` gives the
 * angle for the finger's translation. `release` gives the speed to swing back with, in degrees a second, from the
 * finger's speed in points a second (0 while the angle is still unknown).
 */
export class Grip {
  private from = 0;
  private reach = 0;
  private holding = false;
  private last = 0;

  catch(translationX: number): void {
    this.holding = false;
    this.last = translationX;
  }

  /** The bottle's angle when the finger took it, as the native side reports it. */
  caught(angle: number): void {
    this.from = this.last;
    this.reach = reachOf(angle);
    this.holding = true;
  }

  at(translationX: number): number | null {
    this.last = translationX;
    if (!this.holding) return null;
    return tiltOf(this.reach + translationX - this.from);
  }

  release(translationX: number, velocityX: number): number {
    if (!this.holding) return 0;
    const dx = this.reach + translationX - this.from;
    const slope = (TILT_MAX / TILT_REACH) * (1 - Math.tanh(dx / TILT_REACH) ** 2);
    const speed = slope * velocityX;
    return Math.max(-SWING_FASTEST, Math.min(SWING_FASTEST, speed));
  }
}

/** A rectangle in points, from the top left of the picture it lies on. */
export interface Glass {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Corner radius, so the light keeps to the glass's rounded edge. */
  radius: number;
}

const DRAWING_WIDTH = 100;
const DRAWING_HEIGHT = 320;

/**
 * Where light may glide on CELLR's drawn bottle (ui/bottle.tsx) `height` points tall: the straight part of its body,
 * from where the shoulder has reached its full width to where the base begins to round, a little inside its walls.
 * Read from the drawing's own path, so it follows the shapes as they are.
 */
export function drawnGlass(type: WineType, height: number): Glass {
  const k = SHAPES[shapeFor(type)];
  const [left, right] = k.wall;
  const shoulder = Number(new RegExp(` ${right} (\\d+)V`).exec(k.body)?.[1] ?? k.gloss.y);
  const base = Number(/V(\d+)Q/.exec(k.body)?.[1] ?? k.gloss.y + k.gloss.h);
  const scale = height / DRAWING_HEIGHT;
  const inset = 2;
  return {
    left: (left + inset) * scale,
    top: shoulder * scale,
    width: (right - left - inset * 2) * scale,
    height: (base - shoulder) * scale,
    radius: 4 * scale,
  };
}

/**
 * A library bottle picture as it is drawn in a box `boxWidth` × `height` points: fitted whole (`contain`) and centred,
 * so a wide or square picture is less tall than the box.
 */
export function pictureBox(boxWidth: number, height: number, aspect: number): Glass {
  const width = Math.min(boxWidth, height * aspect);
  const tall = width / aspect;
  return { left: (boxWidth - width) / 2, top: (height - tall) / 2, width, height: tall, radius: 0 };
}

/**
 * Where the shade of the side turning away may lie on a library bottle picture: its outline is not known, and a
 * cut-out bottle has the page around its neck and shoulders, so only the middle of its body, where any bottle is
 * glass (the middle 52% across, from 44% to 90% down), inside the picture as it is fitted (pictureBox). A picture
 * may have a background of its own, so no light glides over it (Sheen's `light={false}`).
 */
export function pictureBody(boxWidth: number, height: number, aspect: number): Glass {
  const fitted = pictureBox(boxWidth, height, aspect);
  return {
    left: fitted.left + fitted.width * 0.24,
    top: fitted.top + fitted.height * 0.44,
    width: fitted.width * 0.52,
    height: fitted.height * 0.46,
    radius: fitted.width * 0.06,
  };
}

/** How dark the side turning away gets at the end of a turn. */
export const DUSK_MOST = 0.32;

/** The drawn bottle's width at `height`. */
export const drawnWidth = (height: number) => (height * DRAWING_WIDTH) / DRAWING_HEIGHT;

/**
 * The light on `glass` for each angle: a soft band `band` points wide that stands in the middle facing the reader and
 * slides to the edge as the bottle turns (the other way to the turn, staying on the glass), brightest at the ends of a
 * turn and gone at rest, so a bottle that is not turned shows only its own highlight. `dusk` darkens the side that
 * turns away, so the bottle reads as round: none at rest, DUSK_MOST at TILT_MAX.
 */
export function sheenOf(glass: Glass) {
  const band = Math.max(8, glass.width * 0.42);
  return {
    band,
    angles: [-TILT_MAX, 0, TILT_MAX],
    travel: [glass.width - band, (glass.width - band) / 2, 0],
    fadeAngles: [-TILT_MAX, -4, 0, 4, TILT_MAX],
    opacity: [0.75, 0.25, 0, 0.25, 0.75],
    duskAngles: [0, TILT_MAX],
    dusk: [0, DUSK_MOST],
  };
}
