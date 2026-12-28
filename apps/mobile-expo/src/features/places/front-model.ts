import { rack3d, type StorageKind, type WineType } from "@cellr/domain";
import { WINE_TINT } from "./kinds";

/**
 * A PLACE SEEN STRAIGHT FROM THE FRONT (floor-plan.tsx, in the Cellar's racks view), as pure drawing: where every spot is, the body of the rack,
 * cabinet, shelving, fridge or wall mount in the 3D view's own materials (rack3d.STORAGE_LOOK), and in each spot either
 * the round end of a bottle lying neck forward (its glass, its capsule in the wine's colour, a light on it) or an empty
 * hollow waiting for one. Pure, so the tests drive it and the same drawing can be shown outside the app.
 *
 * The wine's kind shows in more than its colour: the glass (dark, clear or amber), a wire cage on a sparkling wine, a
 * drop of wax on a fortified one, and a smaller half bottle for a dessert wine. The CELLR mark is embossed on the
 * capsule where a spot is big enough to show it cleanly (MARK_MIN), and left out below that.
 *
 * Detail follows the size of a spot and the number of spots, so that a 30 by 30 place stays one shape a spot: "full"
 * (shadow, glass, capsule, light, cage or wax), "simple" (glass, capsule, cage or wax) and "dot" (the capsule's colour
 * in a rim of its glass). A place of more than BUSY spots is drawn "simple" at most and without the mark, so that a
 * tall one stays light. A storage kind or a wine type this version does not know is drawn as a plain one.
 */

export const MIN_CELL = 8;
export const MAX_CELL = 44;
/** A spot this big or bigger is tapped for its bottle; smaller, the plan as a whole opens the place. */
export const TAP_CELL = 24;
/** A spot this big or bigger carries the CELLR mark on its capsule. */
export const MARK_MIN = 28;
/** A place with more spots than this is drawn simpler and without the mark (a 12 by 8 fridge still has it). */
export const BUSY = 96;
/** The gold ring of what a highlight lights: one fixed gold, as the materials under it are the same in both themes. */
export const RING = "#f6c453";
/** The dark edge round that ring, so it stands out on light wood and on dark glass alike. */
export const RING_EDGE = "rgba(0,0,0,0.55)";

export type Detail = "full" | "simple" | "dot";
export const detailOf = (size: number): Detail =>
  size >= 20 ? "full" : size >= 12 ? "simple" : "dot";

const { STORAGE_LOOK, GLASS } = rack3d;

const own = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);
/** A kind of storage this version does not know is drawn as "other". */
const knownKind = (kind: StorageKind): StorageKind => (own(STORAGE_LOOK, kind) ? kind : "other");
/** A wine type this version does not know: a plain bottle, clear glass and a bronze capsule. */
const PLAIN = "plain";
type Bottle = WineType | typeof PLAIN;
const bottleOf = (type: WineType): Bottle => (own(GLASS, type) ? type : PLAIN);
const glassOf = (b: Bottle) => (b === PLAIN ? "#6f7a72" : GLASS[b]);
const tintOf = (b: Bottle) => (b === PLAIN ? "#a07a4a" : WINE_TINT[b]);

/** Kinds whose bottles lie on boards (a shelf under each row); the others hold them in hollows or on rails. */
const BOARDS: ReadonlySet<StorageKind> = new Set(["cabinet", "shelving", "fridge"]);

export interface FrontLayout {
  rows: number;
  cols: number;
  /** One spot's width and height. */
  size: number;
  gap: number;
  /** The frame's thickness round the inside. */
  pad: number;
  /** A shelf's thickness under each row but the last (0: no shelves). */
  board: number;
  width: number;
  height: number;
  /** How much of each bottle is drawn (detailOf, simpler for a busy place). */
  detail: Detail;
  /** Whether the capsules carry the CELLR mark. */
  marks: boolean;
}

const gapOf = (size: number) => Math.max(2, Math.round(size * 0.14));
const padOf = (size: number) => Math.max(6, Math.round(size * 0.42));
const widthOf = (cols: number, size: number) =>
  2 * padOf(size) + cols * size + (cols - 1) * gapOf(size);

/**
 * The biggest spot that lets every position fit `width` (no sideways scroll), within MIN_CELL..MAX_CELL. A place too
 * wide even at MIN_CELL (30 positions on a 375-point phone) closes its gaps and frame, and goes below MIN_CELL if it
 * must.
 */
export function frontLayout(
  kind: StorageKind,
  rows: number,
  cols: number,
  width: number,
): FrontLayout {
  const r = Math.max(1, rows);
  const c = Math.max(1, cols);
  let size = MAX_CELL;
  while (size > MIN_CELL && widthOf(c, size) > width) size -= 1;
  let gap = gapOf(size);
  let pad = padOf(size);
  if (2 * pad + c * size + (c - 1) * gap > width) {
    gap = 1;
    pad = 4;
    size = Math.max(3, Math.min(MIN_CELL, Math.floor((width - 2 * pad - (c - 1) * gap) / c)));
  }
  const board = BOARDS.has(kind) ? Math.max(1, Math.round(size * 0.18)) : 0;
  const busy = r * c > BUSY;
  const detail = detailOf(size);
  return {
    rows: r,
    cols: c,
    size,
    gap,
    pad,
    board,
    width: 2 * pad + c * size + (c - 1) * gap,
    height: 2 * pad + r * size + (r - 1) * (gap + board),
    detail: busy && detail === "full" ? "simple" : detail,
    marks: size >= MARK_MIN && !busy,
  };
}

/** The middle of a spot (row and col from 1). */
export function spotCentre(
  layout: FrontLayout,
  row: number,
  col: number,
): { x: number; y: number } {
  const { pad, size, gap, board } = layout;
  return {
    x: pad + (col - 1) * (size + gap) + size / 2,
    y: pad + (row - 1) * (size + gap + board) + size / 2,
  };
}

// --- colour ---------------------------------------------------------------------------------------------------

const hex = (c: string) => {
  const v = c.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
};
/** `a` mixed with `b`: t = 0 is a, 1 is b. */
export function mix(a: string, b: string, t: number): string {
  const x = hex(a);
  const y = hex(b);
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i]! - v) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}
const lighter = (c: string, t: number) => mix(c, "#ffffff", t);
const darker = (c: string, t: number) => mix(c, "#000000", t);

// --- drawing --------------------------------------------------------------------------------------------------

export interface Stop {
  offset: number;
  color: string;
  opacity?: number;
}
/** A gradient over the shape it fills (fractions of its box). */
export type Gradient =
  | {
      id: string;
      type: "radial";
      cx: number;
      cy: number;
      r: number;
      fx: number;
      fy: number;
      stops: Stop[];
    }
  | { id: string; type: "linear"; x1: number; y1: number; x2: number; y2: number; stops: Stop[] };

interface Paint {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
}
export type Shape =
  | ({ type: "rect"; x: number; y: number; w: number; h: number; rx?: number } & Paint)
  | ({ type: "circle"; cx: number; cy: number; r: number } & Paint)
  | ({ type: "line"; x1: number; y1: number; x2: number; y2: number } & Paint);

/** The CELLR mark on a capsule: where, how big, and its two tones (the raised face and its shadow). */
export interface Mark {
  x: number;
  y: number;
  /** The capsule's radius: the mark stands inside it. */
  r: number;
  /** The mark's height (its width follows the logo's own proportion). */
  h: number;
  face: string;
  shadow: string;
  opacity: number;
}

export interface FrontDrawing {
  width: number;
  height: number;
  gradients: Gradient[];
  shapes: Shape[];
  marks: Mark[];
  /** Gold rings round what a highlight lights. */
  rings: { x: number; y: number; r: number }[];
}

/** What sits in a spot: a bottle of a kind of wine (lit, dimmed or neither) or nothing. */
export interface SpotFill {
  row: number;
  col: number;
  type: WineType | null;
  /** null: no highlight; true: lit; false: dimmed. */
  lit: boolean | null;
}

/** The dim of a bottle a highlight leaves out: the old app's. */
export const DIMMED = 0.22;

/** A dessert wine is a half bottle: a smaller round end. */
const SCALE: Partial<Record<WineType, number>> = { dessert: 0.82 };

/** Every gradient a place may use: one glass and one capsule per kind of wine, and the body's own. */
function gradientsFor(kind: StorageKind): Gradient[] {
  const look = STORAGE_LOOK[kind];
  const frame = look.frame.tone;
  const out: Gradient[] = [
    {
      id: "frame",
      type: "linear",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 1,
      stops: [
        { offset: 0, color: lighter(frame, look.frame.material === "wood" ? 0.16 : 0.1) },
        { offset: 1, color: darker(frame, 0.22) },
      ],
    },
    {
      id: "back",
      type: "linear",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 1,
      stops: [
        {
          offset: 0,
          color: look.glow ? mix(look.back, "#f2d9a6", 0.34) : lighter(look.back, 0.06),
        },
        { offset: look.glow ? 0.32 : 1, color: look.back },
        ...(look.glow ? [{ offset: 1, color: darker(look.back, 0.2) }] : []),
      ],
    },
    {
      id: "board",
      type: "linear",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 1,
      stops: [
        { offset: 0, color: lighter(look.shelf.tone, 0.2) },
        { offset: 1, color: darker(look.shelf.tone, 0.18) },
      ],
    },
    {
      // an empty spot: a hollow in the dark, a little light caught on its lower rim
      id: "hollow",
      type: "radial",
      cx: 0.5,
      cy: 0.5,
      r: 0.5,
      fx: 0.5,
      fy: 0.38,
      stops: [
        { offset: 0, color: darker(look.back, 0.45) },
        { offset: 0.72, color: darker(look.back, 0.2) },
        {
          offset: 1,
          color: lighter(kind === "rack" || kind === "other" ? frame : look.back, 0.28),
        },
      ],
    },
    {
      // an empty spot on a shelf: the soft shade where a bottle would lie, its edge caught in the light
      id: "cradle",
      type: "radial",
      cx: 0.5,
      cy: 0.5,
      r: 0.5,
      fx: 0.5,
      fy: 0.6,
      stops: [
        { offset: 0, color: darker(look.back, 0.5), opacity: 0.55 },
        { offset: 0.8, color: darker(look.back, 0.3), opacity: 0.35 },
        { offset: 1, color: lighter(look.back, 0.35), opacity: 0.6 },
      ],
    },
  ];
  for (const type of [...Object.keys(GLASS), PLAIN] as Bottle[]) {
    const glass = glassOf(type);
    const tint = tintOf(type);
    out.push(
      {
        id: `glass-${type}`,
        type: "radial",
        cx: 0.5,
        cy: 0.5,
        r: 0.5,
        fx: 0.36,
        fy: 0.32,
        stops: [
          { offset: 0, color: lighter(glass, 0.32) },
          { offset: 0.7, color: glass },
          { offset: 1, color: darker(glass, 0.45) },
        ],
      },
      {
        id: `foil-${type}`,
        type: "radial",
        cx: 0.5,
        cy: 0.5,
        r: 0.5,
        fx: 0.36,
        fy: 0.3,
        stops: [
          { offset: 0, color: lighter(tint, 0.42) },
          { offset: 0.55, color: tint },
          { offset: 1, color: darker(tint, 0.35) },
        ],
      },
    );
  }
  return out;
}

/** The body: frame, inside, shelves, dividers, and for a fridge its light and glass door. Under the spots. */
function bodyOf(kind: StorageKind, layout: FrontLayout): { under: Shape[]; over: Shape[] } {
  const look = STORAGE_LOOK[kind];
  const { width, height, pad, size, gap, board, rows, cols } = layout;
  const inset = Math.max(3, pad * 0.55);
  const radius = Math.min(14, pad);
  const under: Shape[] = [
    { type: "rect", x: 0, y: 0, w: width, h: height, rx: radius, fill: "url(#frame)" },
    {
      type: "rect",
      x: inset,
      y: inset,
      w: width - 2 * inset,
      h: height - 2 * inset,
      rx: Math.max(2, radius - inset / 2),
      // a rack is wood all through, with a hollow for each bottle; the others are open inside
      fill: kind === "rack" || kind === "other" ? "url(#frame)" : "url(#back)",
      stroke: darker(look.frame.tone, 0.4),
      strokeWidth: 1,
    },
  ];
  // the shelves under each row but the last (that one lies on the frame)
  for (let r = 1; r < rows && board > 0; r += 1) {
    const y = pad + r * (size + gap + board) - board - gap / 2;
    under.push({ type: "rect", x: inset, y, w: width - 2 * inset, h: board, fill: "url(#board)" });
    // a fridge's slide-out shelf has a metal edge
    if (look.lip)
      under.push({
        type: "line",
        x1: inset,
        y1: y + board,
        x2: width - inset,
        y2: y + board,
        stroke: "#c9ccd1",
        strokeWidth: 1,
        opacity: 0.7,
      });
  }
  // upright dividers between the columns of a cabinet and open shelving
  if (look.dividers && (kind === "cabinet" || kind === "shelving"))
    for (let c = 1; c < cols; c += 1) {
      const x = pad + c * (size + gap) - gap / 2;
      under.push({
        type: "line",
        x1: x,
        y1: inset,
        x2: x,
        y2: height - inset,
        stroke: darker(look.frame.tone, 0.25),
        strokeWidth: Math.max(1, gap * 0.6),
        opacity: 0.8,
      });
    }
  // a wall mount: a steel rail behind each row
  if (kind === "wall")
    for (let r = 1; r <= rows; r += 1) {
      const y = pad + (r - 1) * (size + gap + board) + size / 2;
      under.push({
        type: "rect",
        x: inset,
        y: y - Math.max(1, size * 0.08),
        w: width - 2 * inset,
        h: Math.max(2, size * 0.16),
        rx: 1,
        fill: lighter(look.frame.tone, 0.25),
      });
    }
  const over: Shape[] = [];
  if (kind === "fridge") {
    // the glass door over it all: a faint sheen, a band of reflected light, and its handle
    over.push(
      {
        type: "rect",
        x: inset,
        y: inset,
        w: width - 2 * inset,
        h: height - 2 * inset,
        rx: Math.max(2, radius - inset / 2),
        fill: "#dfe8ef",
        opacity: 0.07,
        stroke: "#dfe8ef",
        strokeWidth: 1,
      },
      {
        type: "rect",
        x: width - inset - Math.max(2, pad * 0.25),
        y: height * 0.3,
        w: Math.max(2, pad * 0.22),
        h: height * 0.4,
        rx: 2,
        fill: "#c9ccd1",
        opacity: 0.85,
      },
    );
  }
  return { under, over };
}

/** A bottle lying neck forward: its round end, in the spot's middle. */
function bottleEnd(
  type: Bottle,
  x: number,
  y: number,
  size: number,
  detail: Detail,
  lit: boolean | null,
): Shape[] {
  const opacity = lit === false ? DIMMED : 1;
  const s = size * (type === PLAIN ? 1 : (SCALE[type] ?? 1));
  if (detail === "dot") {
    // the capsule in a thin rim of its glass, so a dark wine does not sink into dark wood; lit, the rim is gold
    const dot: Shape[] = [
      {
        type: "circle",
        cx: x,
        cy: y,
        r: s * 0.42,
        fill: `url(#foil-${type})`,
        stroke: lit === true ? RING : lighter(glassOf(type), 0.55),
        strokeWidth: lit === true ? Math.max(1.2, s * 0.14) : Math.max(0.7, s * 0.09),
        opacity,
      },
    ];
    // a sparkling wine's pale cork in the middle, told apart from a white
    if (type === "sparkling")
      dot.push({ type: "circle", cx: x, cy: y, r: s * 0.13, fill: "#f3ecd6", opacity });
    return dot;
  }
  const glassR = s * 0.47;
  const capR = s * (type === "fortified" ? 0.32 : 0.29);
  const out: Shape[] = [];
  if (detail === "full")
    out.push({
      type: "circle",
      cx: x,
      cy: y + s * 0.05,
      r: glassR,
      fill: "#000000",
      opacity: 0.32 * opacity,
    });
  out.push(
    {
      type: "circle",
      cx: x,
      cy: y,
      r: glassR,
      fill: `url(#glass-${type})`,
      // the glass's edge catching the light
      stroke: lighter(glassOf(type), 0.45),
      strokeWidth: detail === "full" ? 0.8 : 0.6,
      opacity,
    },
    {
      type: "circle",
      cx: x,
      cy: y,
      r: capR,
      fill: `url(#foil-${type})`,
      stroke: darker(tintOf(type), 0.45),
      strokeWidth: detail === "full" ? 0.6 : 0,
      opacity,
    },
  );
  if (type === "sparkling") {
    // the wire cage round the cork: its ring, and (in full) the four twists that hold it, clear of the middle
    const wire = {
      stroke: "#e8e2cf",
      strokeWidth: Math.max(0.6, s * 0.03),
      opacity: 0.85 * opacity,
    };
    out.push({ type: "circle", cx: x, cy: y, r: capR * 1.08, fill: "none", ...wire });
    if (detail === "full")
      for (const a of [0.25, 0.75, 1.25, 1.75]) {
        const dx = Math.cos(a * Math.PI);
        const dy = Math.sin(a * Math.PI);
        out.push({
          type: "line",
          x1: x + dx * capR * 0.78,
          y1: y + dy * capR * 0.78,
          x2: x + dx * capR * 1.32,
          y2: y + dy * capR * 1.32,
          ...wire,
        });
      }
  }
  if (type === "fortified")
    // a drop of wax run over the capsule's edge
    out.push({
      type: "circle",
      cx: x + capR * 0.35,
      cy: y + capR * 0.95,
      r: capR * 0.32,
      fill: darker(tintOf(type), 0.15),
      opacity,
    });
  if (detail === "full")
    // the light caught on the glass
    out.push({
      type: "circle",
      cx: x - glassR * 0.48,
      cy: y - glassR * 0.5,
      r: Math.max(0.8, glassR * 0.16),
      fill: "#ffffff",
      opacity: 0.32 * opacity,
    });
  return out;
}

/** An empty spot: a hollow for a bottle (pegs on a wall mount). */
function emptySpot(kind: StorageKind, x: number, y: number, size: number, detail: Detail): Shape[] {
  if (kind === "wall") {
    const peg = Math.max(1.2, size * 0.09);
    const steel = lighter(STORAGE_LOOK.wall.frame.tone, 0.45);
    return [
      { type: "circle", cx: x - size * 0.22, cy: y, r: peg, fill: steel },
      { type: "circle", cx: x + size * 0.22, cy: y, r: peg, fill: steel },
    ];
  }
  // a rack has a hole for each bottle; a shelf only the place where one would lie
  const hole = kind === "rack" || kind === "other";
  return [
    {
      type: "circle",
      cx: x,
      cy: y,
      r: size * (detail === "dot" ? 0.4 : hole ? 0.47 : 0.44),
      fill: hole ? "url(#hollow)" : "url(#cradle)",
    },
  ];
}

/** The whole place from the front, with what sits in each spot. */
export function frontDrawing(
  storage: StorageKind,
  layout: FrontLayout,
  spots: readonly SpotFill[],
): FrontDrawing {
  const kind = knownKind(storage);
  const { detail } = layout;
  const body = bodyOf(kind, layout);
  const shapes: Shape[] = [...body.under];
  const marks: Mark[] = [];
  const rings: FrontDrawing["rings"] = [];
  for (const spot of spots) {
    const { x, y } = spotCentre(layout, spot.row, spot.col);
    if (spot.type === null) {
      shapes.push(...emptySpot(kind, x, y, layout.size, detail));
      continue;
    }
    const type = bottleOf(spot.type);
    const opacity = spot.lit === false ? DIMMED : 1;
    shapes.push(...bottleEnd(type, x, y, layout.size, detail, spot.lit));
    const s = layout.size * (type === PLAIN ? 1 : (SCALE[type] ?? 1));
    if (layout.marks) {
      const foil = tintOf(type);
      marks.push({
        x,
        y,
        r: s * 0.29,
        h: s * 0.29 * 1.7,
        // pressed into the foil: a light face and a darker edge below it
        face: lighter(foil, 0.72),
        shadow: darker(foil, 0.55),
        opacity,
      });
    }
    // at dot size the dot itself is lit (bottleEnd): rings round neighbours would run into a mesh
    if (spot.lit === true && detail !== "dot") rings.push({ x, y, r: s * 0.5 + 2.5 });
  }
  shapes.push(...body.over);
  return {
    width: layout.width,
    height: layout.height,
    gradients: gradientsFor(kind),
    shapes,
    marks,
    rings,
  };
}
