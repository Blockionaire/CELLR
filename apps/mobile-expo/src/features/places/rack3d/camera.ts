import { rack3d } from "@cellr/domain";
import { bottleBox, type RackScene, type SceneBottle, type SceneGhost } from "./scene-model";

/**
 * THE CAMERA AROUND A PLACE, in plain numbers: it looks at `target` (at first the middle of the front) from `distance`
 * away, turned `azimuth` round to the side and `elevation` up. One finger turns it (up to looking from above), two
 * fingers bring it closer or further and move it, and a tap is a ray from the eye through the finger, tested against
 * each bottle's box. The scene (three-scene.ts) places
 * its camera with `eyeOf`, so what is drawn and what a tap finds are worked out from the same numbers.
 */

export type Vec3 = readonly [number, number, number];

export interface Orbit {
  azimuth: number;
  elevation: number;
  distance: number;
  /** The point looked at. */
  target: Vec3;
}

const ORIGIN: Vec3 = [0, 0, 0];
/** What a tap goes past: the light strip, and a display with its figures, which stands just before the bottles. */
const OUT_OF_THE_WAY: ReadonlySet<string> = new Set(["glow", "display", "digit"]);

export interface Limits {
  azimuth: number;
  elevationMin: number;
  elevationMax: number;
  near: number;
  far: number;
  /** How far two fingers may move the point looked at from the middle of the front, sideways and up or down. */
  reach: { x: number; y: number };
}

/** Vertical field of view, as the web's. */
export const FOV_DEGREES = rack3d.FOV;
const TAN = Math.tan((FOV_DEGREES * Math.PI) / 360);

/** As far round as a rack can be turned: past this its sides hide its bottles. */
export const MAX_AZIMUTH = 1.15;
export const MIN_ELEVATION = -0.35;
/** Far enough up to look down onto the top of the place, as the website lets you. */
export const MAX_ELEVATION = 1.15;

/** The distance at which the whole front is in view, and how near and far two fingers may take it. */
export function limitsFor(scene: RackScene, aspect: number): Limits & { fit: number } {
  const fit = rack3d.cameraDistance(scene.rows, scene.cols, aspect);
  // a big rack can be brought close enough to read one bottle; a small one only to about its own size
  const nearest = Math.max(rack3d.BOTTLE_LENGTH * 1.6, fit * 0.22);
  return {
    fit,
    azimuth: MAX_AZIMUTH,
    elevationMin: MIN_ELEVATION,
    elevationMax: MAX_ELEVATION,
    near: Math.min(nearest, fit),
    far: fit * 1.5,
    reach: { x: (scene.cols * rack3d.SLOT) / 2, y: (scene.rows * rack3d.SLOT) / 2 },
  };
}

/** Where the camera starts: the whole front in view, a little from the side and above (the web's start). */
export const startOrbit = (fit: number): Orbit => ({
  azimuth: rack3d.CAMERA_AZIMUTH,
  elevation: rack3d.CAMERA_ELEVATION,
  distance: fit,
  target: ORIGIN,
});

/** Straight from the front: where the camera comes from when the view opens (not under Reduce Motion). */
export const frontOrbit = (fit: number): Orbit => ({
  azimuth: 0,
  elevation: 0,
  distance: fit * 1.08,
  target: ORIGIN,
});

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function clampOrbit(o: Orbit, l: Limits): Orbit {
  return {
    azimuth: clamp(o.azimuth, -l.azimuth, l.azimuth),
    elevation: clamp(o.elevation, l.elevationMin, l.elevationMax),
    distance: clamp(o.distance, l.near, l.far),
    target: [
      clamp(o.target[0], -l.reach.x, l.reach.x),
      clamp(o.target[1], -l.reach.y, l.reach.y),
      clamp(o.target[2], -rack3d.RACK_DEPTH, rack3d.RACK_DEPTH),
    ],
  };
}

/** A drag across the whole width of the view turns the rack half round; one down its height tips it a quarter. */
export const TURN_PER_WIDTH = Math.PI;
export const TILT_PER_HEIGHT = Math.PI / 2;

/** One finger moved by (dx, dy) points over a view of `width` by `height`: the rack turns with the finger. */
export function turn(
  o: Orbit,
  dx: number,
  dy: number,
  width: number,
  height: number,
  l: Limits,
): Orbit {
  return clampOrbit(
    {
      ...o,
      azimuth: o.azimuth - (dx / Math.max(1, width)) * TURN_PER_WIDTH,
      elevation: o.elevation + (dy / Math.max(1, height)) * TILT_PER_HEIGHT,
    },
    l,
  );
}

/** Two fingers spread to `scale` times the distance they started at: the camera comes that much closer. */
export function zoom(start: Orbit, scale: number, l: Limits): Orbit {
  return clampOrbit({ ...start, distance: start.distance / Math.max(0.05, scale) }, l);
}

/**
 * Two fingers moved by (dx, dy) points from where they began (`start`): what is looked at moves with them, by as much
 * as the place moves under them at that distance.
 */
export function moveBy(start: Orbit, dx: number, dy: number, height: number, l: Limits): Orbit {
  const { right, up } = axes(start);
  const perPoint = (2 * start.distance * TAN) / Math.max(1, height);
  const t = start.target;
  return clampOrbit(
    {
      ...start,
      target: [
        t[0] - right[0] * dx * perPoint + up[0] * dy * perPoint,
        t[1] - right[1] * dx * perPoint + up[1] * dy * perPoint,
        t[2] - right[2] * dx * perPoint + up[2] * dy * perPoint,
      ],
    },
    l,
  );
}

/** The turn's speed when the finger lets go, in radians a second, from the finger's speed in points a second. */
export function spinOf(vx: number, vy: number, width: number, height: number): Spin {
  return {
    azimuth: -(vx / Math.max(1, width)) * TURN_PER_WIDTH,
    elevation: (vy / Math.max(1, height)) * TILT_PER_HEIGHT,
  };
}

export interface Spin {
  azimuth: number;
  elevation: number;
}

export const STILL: Spin = { azimuth: 0, elevation: 0 };
/** How quickly a spin dies down (per second), and below what speed it has stopped. */
export const SPIN_DECAY = 5;
export const SPIN_STOP = 0.02;
/** A finger that flicks faster than this is held to it: a turn never runs away. */
export const SPIN_MAX = 4;

/**
 * The rack going on turning after the finger lets go, for `dt` seconds, slowing down until it stops. At a limit the
 * spin stops there. Under Reduce Motion there is no spin at all (`spinOf` is not used).
 */
export function coast(o: Orbit, spin: Spin, dt: number, l: Limits): { orbit: Orbit; spin: Spin } {
  const s = {
    azimuth: clamp(spin.azimuth, -SPIN_MAX, SPIN_MAX),
    elevation: clamp(spin.elevation, -SPIN_MAX, SPIN_MAX),
  };
  const moved = clampOrbit(
    { ...o, azimuth: o.azimuth + s.azimuth * dt, elevation: o.elevation + s.elevation * dt },
    l,
  );
  const keep = Math.exp(-SPIN_DECAY * dt);
  const next = {
    azimuth: moved.azimuth === o.azimuth + s.azimuth * dt ? s.azimuth * keep : 0,
    elevation: moved.elevation === o.elevation + s.elevation * dt ? s.elevation * keep : 0,
  };
  return { orbit: moved, spin: spinning(next) ? next : STILL };
}

export const spinning = (s: Spin): boolean =>
  Math.abs(s.azimuth) >= SPIN_STOP || Math.abs(s.elevation) >= SPIN_STOP;

/** The camera's eye for an orbit around what it looks at. */
export function eyeOf(o: Orbit): Vec3 {
  const c = Math.cos(o.elevation);
  return [
    o.target[0] + o.distance * c * Math.sin(o.azimuth),
    o.target[1] + o.distance * Math.sin(o.elevation),
    o.target[2] + o.distance * c * Math.cos(o.azimuth),
  ];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** The camera's three directions: forward (to the middle of the front), right and up on the screen. */
export function axes(o: Orbit): { eye: Vec3; forward: Vec3; right: Vec3; up: Vec3 } {
  const eye = eyeOf(o);
  const forward = norm(sub(o.target, eye));
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  return { eye, forward, right, up };
}

/** The ray from the eye through the point (x, y) of a view `width` by `height` points (origin top left). */
export function rayThrough(
  o: Orbit,
  x: number,
  y: number,
  width: number,
  height: number,
): { origin: Vec3; dir: Vec3 } {
  const { eye, forward, right, up } = axes(o);
  const aspect = width / Math.max(1, height);
  const nx = (x / Math.max(1, width)) * 2 - 1;
  const ny = 1 - (y / Math.max(1, height)) * 2;
  const dir = norm([
    forward[0] + right[0] * nx * TAN * aspect + up[0] * ny * TAN,
    forward[1] + right[1] * nx * TAN * aspect + up[1] * ny * TAN,
    forward[2] + right[2] * nx * TAN * aspect + up[2] * ny * TAN,
  ]);
  return { origin: eye, dir };
}

/** Where a point of the scene appears in the view (points, origin top left), or null when it is behind the eye. */
export function project(
  o: Orbit,
  p: Vec3,
  width: number,
  height: number,
): { x: number; y: number } | null {
  const { eye, forward, right, up } = axes(o);
  const d = sub(p, eye);
  const depth = dot(d, forward);
  if (depth <= 0) return null;
  const aspect = width / Math.max(1, height);
  const nx = dot(d, right) / (depth * TAN * aspect);
  const ny = dot(d, up) / (depth * TAN);
  return { x: ((nx + 1) / 2) * width, y: ((1 - ny) / 2) * height };
}

/** Where a ray enters a box, or null when it misses it (the slab test). */
export function hitBox(origin: Vec3, dir: Vec3, box: { min: Vec3; max: Vec3 }): number | null {
  let near = -Infinity;
  let far = Infinity;
  for (let i = 0; i < 3; i += 1) {
    const o = origin[i]!;
    const d = dir[i]!;
    const lo = box.min[i]!;
    const hi = box.max[i]!;
    if (Math.abs(d) < 1e-12) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    near = Math.max(near, t1);
    far = Math.min(far, t2);
    if (near > far) return null;
  }
  if (far < 0) return null;
  return Math.max(0, near);
}

/** The box a board fills. */
const boardBox = (b: { at: readonly number[]; size: readonly number[] }) => ({
  min: [b.at[0]! - b.size[0]! / 2, b.at[1]! - b.size[1]! / 2, b.at[2]! - b.size[2]! / 2] as Vec3,
  max: [b.at[0]! + b.size[0]! / 2, b.at[1]! + b.size[1]! / 2, b.at[2]! + b.size[2]! / 2] as Vec3,
});

/**
 * What a tap at (x, y) lands on first: the nearest bottle the ray from the eye goes through, unless a board of the
 * furniture is in front of it (a tap on the frame takes nothing out from behind it); with how far along the ray.
 * The light strip and a display are no obstacle, nor a cooler's door (scene-model.ts, Board.door). Null beside them all.
 */
export function hitAt(
  scene: RackScene,
  o: Orbit,
  x: number,
  y: number,
  width: number,
  height: number,
): { bottle: SceneBottle; distance: number } | null {
  const { origin, dir } = rayThrough(o, x, y, width, height);
  let best: SceneBottle | null = null;
  let nearest = Infinity;
  for (const b of scene.bottles) {
    const t = hitBox(origin, dir, bottleBox(b));
    if (t !== null && t < nearest) {
      nearest = t;
      best = b;
    }
  }
  if (!best) return null;
  for (const board of scene.boards) {
    if (OUT_OF_THE_WAY.has(board.material) || board.door) continue;
    const t = hitBox(origin, dir, boardBox(board));
    if (t !== null && t < nearest) return null;
  }
  return { bottle: best, distance: nearest };
}

/**
 * The empty spot (its ghost, scene-model.ts) a tap at (x, y) lands on, asked only when it lands on no bottle at all
 * (`hitAt` null): a real bottle always wins, so the ghosts never make a bottle harder to take out. A board in front of
 * it stops it as it stops a bottle.
 */
export function ghostHitAt(
  scene: RackScene,
  o: Orbit,
  x: number,
  y: number,
  width: number,
  height: number,
): { ghost: SceneGhost; distance: number } | null {
  const { origin, dir } = rayThrough(o, x, y, width, height);
  let best: SceneGhost | null = null;
  let nearest = Infinity;
  for (const g of scene.ghosts) {
    const t = hitBox(origin, dir, bottleBox(g));
    if (t !== null && t < nearest) {
      nearest = t;
      best = g;
    }
  }
  if (!best) return null;
  for (const board of scene.boards) {
    if (OUT_OF_THE_WAY.has(board.material) || board.door) continue;
    const t = hitBox(origin, dir, boardBox(board));
    if (t !== null && t < nearest) return null;
  }
  return { ghost: best, distance: nearest };
}

/** The bottle a tap at (x, y) lands on (`hitAt`), or null. */
export function pickBottle(
  scene: RackScene,
  o: Orbit,
  x: number,
  y: number,
  width: number,
  height: number,
): SceneBottle | null {
  return hitAt(scene, o, x, y, width, height)?.bottle ?? null;
}

/** A spot smaller than this on the screen (points) is too small to tap one bottle surely: a tap brings it closer. */
export const MIN_SPOT = 30;
/** How large a spot is after such a tap. */
export const CLOSER_SPOT = 52;

/** How large (points) one spot looks at this distance along the view, in a view `height` points tall. */
export const spotOnScreen = (distance: number, height: number): number =>
  (rack3d.SLOT * height) / (2 * Math.max(1e-6, distance) * TAN);

/** Close enough to a spot that looks `spot` points large to be sure of it: straight at it, as near as the camera may come. */
const closerTo = (o: Orbit, at: Vec3, spot: number, l: Limits): Orbit =>
  clampOrbit({ ...o, distance: o.distance * (spot / CLOSER_SPOT), target: [at[0], at[1], 0] }, l);

/**
 * Where the camera goes for one bottle that is looked for ("Where is it?"): `rest`, the whole place, while its spot is
 * large enough there to be seen at a glance; otherwise closer, to that spot.
 */
export function orbitFor(bottle: SceneBottle, rest: Orbit, height: number, l: Limits): Orbit {
  const spot = spotOnScreen(rest.distance, height);
  return spot >= MIN_SPOT ? rest : closerTo(rest, bottle.at, spot, l);
}

/**
 * What a tap does: take out the bottle it lands on, when its spot is large enough on the screen to be sure which one
 * was meant; otherwise come closer first, to that bottle, so the next tap can be sure. When the camera is as close as
 * it may come, the bottle is taken out all the same. With `ghosts` (a bottle can be added here), a tap on no bottle
 * that lands on an empty spot's ghost fills it (`fill`), under the same rule of coming closer first.
 */
export function tapAt(
  scene: RackScene,
  o: Orbit,
  x: number,
  y: number,
  width: number,
  height: number,
  l: Limits,
  ghosts = false,
): { take: SceneBottle } | { fill: SceneGhost } | { closer: Orbit } | null {
  const hit = hitAt(scene, o, x, y, width, height);
  const ghost = !hit && ghosts ? ghostHitAt(scene, o, x, y, width, height) : null;
  const found = hit
    ? { at: hit.bottle.at, distance: hit.distance, done: { take: hit.bottle } }
    : ghost
      ? { at: ghost.ghost.at, distance: ghost.distance, done: { fill: ghost.ghost } }
      : null;
  if (!found) return null;
  const spot = spotOnScreen(found.distance, height);
  if (spot >= MIN_SPOT) return found.done;
  const closer = closerTo(o, found.at, spot, l);
  return closer.distance < o.distance - 1e-6 ? { closer } : found.done;
}
