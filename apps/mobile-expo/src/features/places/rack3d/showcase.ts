import { rack3d } from "@cellr/domain";
import { axes, FOV_DEGREES, type Orbit, type Vec3 } from "./camera";

/**
 * A BOTTLE TAKEN OUT OF THE RACK, as the website does it: tapped, it slides out of its spot along its own length,
 * stands up and glides forward to stand on display in front of the rack, where a finger turns it. Put back, the same
 * movement plays backwards, so it lies down exactly where it came from. The movement is the web's own
 * (`rack3d.showcasePhases`, its 1.4 s out and 0.85 s home); where the bottle stands is worked out for the phone: in the
 * part of the view the card below leaves free.
 *
 * Under Reduce Motion nothing travels: the bottle is on display at once, and back in its spot at once, and it turns only
 * while the finger moves it (no spin after a flick).
 */

const { BOTTLE_LENGTH, SHAPES, SLIDE_OUT, SHOWCASE_DEPTH, showcasePhases } = rack3d;

/** The web's timings for a bottle that physically leaves its slot (storage3d/showcase-film.ts, FILM_SECONDS). */
export const SHOWCASE_SECONDS = { out: 1.4, home: 0.85 } as const;

export interface Showcase {
  bottleId: string;
  /** 0 = lying in its spot, 1 = on display. */
  progress: number;
  /** Where it is going: out to the display or home to its spot. */
  heading: "out" | "home";
  /** How far it has been turned round its own length (radians), and how fast it still turns (radians a second). */
  turn: number;
  spin: number;
}

export const takeOut = (bottleId: string, reduced: boolean): Showcase => ({
  bottleId,
  progress: reduced ? 1 : 0,
  heading: "out",
  turn: 0,
  spin: 0,
});

/** Out far enough to be turned by a finger: standing, or nearly. */
export const onDisplay = (s: Showcase): boolean => s.heading === "out" && s.progress >= 0.6;

/** On its way home (at once under Reduce Motion). */
export const putBack = (s: Showcase, reduced: boolean): Showcase => ({
  ...s,
  heading: "home",
  progress: reduced ? 0 : s.progress,
  spin: 0,
});

/** How quickly a turned bottle slows down (per second), below what speed it stops, and the fastest it turns. */
export const TURN_DECAY = 3.2;
export const TURN_STOP = 0.05;
export const TURN_MAX = 14;
/** A drag across the whole view turns the bottle once round. */
export const TURN_PER_WIDTH = Math.PI * 2;

/** A finger moved by `dx` from where the turn began (`from`), over a view `width` wide. */
export const turnedBy = (from: number, dx: number, width: number): number =>
  from + (dx / Math.max(1, width)) * TURN_PER_WIDTH;

/** The spin a flick leaves behind, from the finger's speed in points a second (none under Reduce Motion). */
export const flickSpin = (vx: number, width: number, reduced: boolean): number =>
  reduced ? 0 : Math.max(-TURN_MAX, Math.min(TURN_MAX, (vx / Math.max(1, width)) * TURN_PER_WIDTH));

/**
 * The showcase `dt` seconds on: further out or home, and turning on while it spins. Null once it is home: the bottle
 * lies in its spot again and is drawn with the others. `moving`: whether another frame is needed.
 */
export function stepShowcase(
  s: Showcase,
  dt: number,
): { showcase: Showcase | null; moving: boolean } {
  const seconds = s.heading === "out" ? SHOWCASE_SECONDS.out : SHOWCASE_SECONDS.home;
  const target = s.heading === "out" ? 1 : 0;
  const delta = dt / seconds;
  const progress =
    s.heading === "out" ? Math.min(1, s.progress + delta) : Math.max(0, s.progress - delta);
  const keep = Math.exp(-TURN_DECAY * dt);
  const spin = Math.abs(s.spin * keep) < TURN_STOP ? 0 : s.spin * keep;
  const next: Showcase = { ...s, progress, turn: s.turn + s.spin * dt, spin };
  if (s.heading === "home" && progress === 0) return { showcase: null, moving: false };
  return { showcase: next, moving: progress !== target || spin !== 0 };
}

export interface Display {
  /** Where the bottle's middle stands, upright. */
  at: Vec3;
  /** How much larger than in the rack it is drawn. */
  scale: number;
  /** The box it takes on the screen, by its middle (points from the top left): a tap on it leaves it there. */
  screen: { x: number; y: number; width: number; height: number };
}

/** Room kept clear around the bottle on display (points). */
const INSET = 12;
/** The widest bottle's diameter to its length: a tall bottle is kept inside a narrow space. */
const SLENDER = (2 * Math.max(...Object.values(SHAPES).map((s) => s.radius))) / BOTTLE_LENGTH;

/**
 * Where the bottle stands on display: upright in the middle of the part of the view above the card (`freeBottom`, in
 * points from the top), as tall as that part allows with a margin, a little way in front of the camera. Its size on
 * the screen is the same for every rack and every camera distance.
 */
export function displayOf(
  orbit: Orbit,
  width: number,
  height: number,
  freeBottom: number,
): Display {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const top = INSET;
  const bottom = Math.max(top + 1, Math.min(h, freeBottom) - INSET);
  const free = bottom - top;
  const tall = Math.min(free * 0.9, ((w - 2 * INSET) * 0.8) / SLENDER);
  const tan = Math.tan((FOV_DEGREES * Math.PI) / 360);
  // as on the web: in front of the rack, not further than the web's own depth
  const depth = Math.min(SHOWCASE_DEPTH, Math.max(1.5, orbit.distance * 0.45));
  const halfH = depth * tan;
  const y = 1 - ((top + bottom) / 2 / h) * 2; // -1 at the bottom, 1 at the top; in the middle across
  const { eye, forward, up } = axes(orbit);
  const at: Vec3 = [
    eye[0] + forward[0] * depth + up[0] * y * halfH,
    eye[1] + forward[1] * depth + up[1] * y * halfH,
    eye[2] + forward[2] * depth + up[2] * y * halfH,
  ];
  const scale = ((tall / h) * 2 * halfH) / BOTTLE_LENGTH;
  return {
    at,
    scale,
    screen: { x: w / 2, y: (top + bottom) / 2, width: tall * SLENDER, height: tall },
  };
}

export interface Pose {
  /** The bottle's middle. */
  at: Vec3;
  scale: number;
  /** 0 = lying neck forward as in the rack, 1 = upright. */
  rise: number;
  /** Turned round its own length (radians). */
  turn: number;
}

/** The bottle `s.progress` of the way from its spot (`home`, its middle) to the display. */
export function poseOf(home: Vec3, s: Showcase, display: Display): Pose {
  const { slide, rise, glide } = showcasePhases(s.progress);
  const out: Vec3 = [home[0], home[1], home[2] + SLIDE_OUT * slide];
  const mix = (a: number, b: number) => a + (b - a) * glide;
  return {
    at: [mix(out[0], display.at[0]), mix(out[1], display.at[1]), mix(out[2], display.at[2])],
    scale: mix(1, display.scale),
    rise,
    turn: s.turn,
  };
}
