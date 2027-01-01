// The film in numbers: where the bottles, the rack and the camera are at each step of the story. The studio films from these
// numbers (studio/), and the page plays the pictures back by the same ones (film.js).
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ease = (t) => t * t * (3 - 2 * t);
export const L = 3.4; // the length of a bottle; the other sizes follow from it
/** A bottle's size in the picture: on a wide screen, and on a phone. */
export const SIZE = { wide: 1.55, phone: 1.08 };

// value of a track [[p, value], ...] at p; values are numbers or arrays
export function at(track, p) {
  let i = 0;
  while (i < track.length - 2 && p > track[i + 1][0]) i++;
  const [p0, a] = track[i],
    [p1, b] = track[i + 1],
    t = ease(clamp((p - p0) / (p1 - p0)));
  return Array.isArray(a) ? a.map((v, k) => v + (b[k] - v) * t) : a + (b - a) * t;
}

// ---------- the rack: seven columns, five rows, and the two spots of the story as [column, row] from 0
export const COLS = 7,
  ROWS = 5,
  PX = 1.08,
  DEEP = 3.3,
  RS = [3, 2],
  WS = [4, 1];
/** The height of the rack's middle in the scene, and where a spot is in the rack. `r`: half of what lies in it. */
export const rackUp = (wide) => (wide ? 0.12 : 0.35);
export const spot = ([c, r], half) => [
  (c - (COLS - 1) / 2) * PX,
  ((ROWS - 1) / 2 - r) * PX - PX / 2 + 0.05 + half,
];

// ---------- where everything is at each stop (0 hero, 1 label, 2 window, 3 rack, 4 phone)
export const P = {
  pos: [
    [0, [0, 0, 0]],
    [0.3, [0, 0, 0]],
    [0.75, [0, 0.72, 5.6]],
    [1.3, [0, 0.72, 5.6]],
    [1.8, [0, 0, 0.4]],
    [2.3, [0, 0, 0.4]],
    [2.62, [0, 0.1, 3.4]],
  ],
  turn: [
    [0, -0.24],
    [0.3, -0.2],
    [0.75, 0],
    [1.3, 0],
    [1.8, 5.75],
    [2.3, 5.95],
    [2.62, 6.283],
  ],
  lean: [
    [0, 0],
    [1.3, 0],
    [1.8, -0.14],
    [2.3, -0.14],
    [2.55, 0],
  ],
  far: [
    [0, 13.4],
    [1.3, 13.4],
    [2.3, 13.4],
    [2.8, 17.4],
    [3.35, 17.4],
    [3.8, 13.4],
  ],
  rack: [
    [2.15, -34],
    [2.72, -1.8],
    [3.38, -1.8],
    [3.85, -36],
  ],
  fade: [
    [2.15, 0],
    [2.5, 1],
    [3.36, 1],
    [3.62, 0],
  ],
  yaw: [
    [2.3, -0.75],
    [2.8, -0.3],
    [3.3, -0.2],
    [3.8, 0.2],
  ],
  into: [
    [2.56, 0],
    [2.88, 1],
  ],
  out: [
    [3.12, 1],
    [3.46, 0],
  ],
  lit: [
    [0, 0.05],
    [0.35, 0.05],
    [0.8, 0.04],
    [1.35, 0.04],
    [1.72, 0.34],
    [2.3, 0.34],
    [2.6, 0.06],
  ],
  room: [
    [0, 0],
    [1.3, 0.45],
    [2.2, 0.6],
    [2.65, 0],
    [3.4, 0],
    [4, 0.3],
  ],
  glow: [
    [0, 1],
    [0.8, 0.75],
    [1.3, 0.75],
    [1.8, 0.95],
    [2.3, 0.95],
    [2.6, 0],
    [3.5, 0],
  ],
};
// the same on a wide screen: the bottle is in the middle, larger, and the camera goes much closer
export const D = {
  ...P,
  pos: [
    [0, [0, -0.2, 0]],
    [0.3, [0, -0.2, 0]],
    [0.78, [0, 0.93, 7.3]],
    [1.3, [0, 0.93, 7.5]],
    [1.8, [0, 0.16, 0.3]],
    [2.3, [0, 0.2, 0.6]],
    [2.62, [0, 0.1, 3]],
  ],
  lean: [
    [0, 0],
    [1.3, 0],
    [1.8, -0.1],
    [2.3, -0.1],
    [2.55, 0],
  ],
  far: [
    [0, 13.4],
    [2.3, 13.4],
    [2.8, 11.6],
    [3.35, 11],
    [3.8, 13.4],
  ],
  yaw: [
    [2.3, -0.6],
    [2.8, -0.16],
    [3.3, 0.1],
    [3.8, 0.3],
  ],
  glow: [
    [0, 0.55],
    [0.8, 0.5],
    [1.3, 0.5],
    [1.8, 0.7],
    [2.3, 0.7],
    [2.6, 0],
    [3.5, 0],
  ],
};
// the red behind it: a gradient and a rounded arch in front of it, growing at their own speed, so that you walk into it
export const C = {
  far: [
    [0, 1.06],
    [1, 1.3],
    [2, 1.62],
    [2.5, 1.9],
    [3.4, 1.1],
    [4, 1.2],
    [5.2, 1.3],
    [7, 1.75],
  ],
  near: [
    [0, 1],
    [0.45, 1.35],
    [1, 2.5],
    [2.5, 2.5],
    [2.7, 1.08],
    [3.9, 1.11],
    [5.2, 1.15],
    [7, 1.22],
  ],
  lit: [
    [0, 1],
    [0.35, 1],
    [0.8, 0.62],
    [1.35, 0.62],
    [1.75, 0.6],
    [2.15, 0.58],
    [2.6, 0.42],
    [3.3, 0.42],
    [3.9, 0.78],
    [4.9, 0.78],
    [5.4, 0.92],
    [7, 0.88],
  ],
};
