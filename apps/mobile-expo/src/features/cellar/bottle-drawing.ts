import type { WineType } from "@cellr/domain";
import type { BottleShape } from "../../ui/bottle-shapes";
import { wineTints, type Palette } from "../../ui/tokens";

/**
 * The rating bottle's drawing as numbers, apart from rating-bottle.tsx so it runs under Node: the outline of a lying
 * bottle, where the cork sits and where it lands when it pops, and the colours that keep the wine's level legible.
 * Everything is in the drawing's own units (BOX), scaled to the row's width on screen.
 */

/** The drawing's box: a bottle lying on its side, foot on the left, mouth on the right. Nothing is drawn outside it. */
export const BOX = { w: 320, h: 144 } as const;
export const MID = BOX.h / 2;
/** Height over width of the lying bottle. */
export const LYING_ASPECT = BOX.h / BOX.w;

/**
 * The three silhouettes of ui/bottle-shapes.ts lying down, fuller than the shelves' upright drawing so the wine reads
 * at a glance, with a short neck so the last stars still fill a body: a Bordeaux holds its width and turns in late
 * and round; a Burgundy slopes from early on; a Champagne is stouter with a thick ring at the mouth. Half-heights are
 * from the middle line.
 */
export const LYING: Record<
  BottleShape,
  { body: number; bodyEnd: number; neckStart: number; neck: number; lip: number; round: number }
> = {
  bordeaux: { body: 56, bodyEnd: 214, neckStart: 256, neck: 13, lip: 15, round: 0.7 },
  burgundy: { body: 58, bodyEnd: 176, neckStart: 262, neck: 13, lip: 15, round: 0.3 },
  champagne: { body: 62, bodyEnd: 196, neckStart: 260, neck: 15, lip: 19, round: 0.5 },
};
export const FOOT = 8;
/** The mouth, far enough from the box's edge that the cork in it stays inside the box too. */
export const MOUTH = 304;
export const LIP_START = 292;

/** The outline of a lying bottle, clockwise from the foot's top corner. */
export function bodyPath(shape: BottleShape): string {
  const s = LYING[shape];
  const r = 12;
  const top = MID - s.body;
  const bottom = MID + s.body;
  const run = s.neckStart - s.bodyEnd;
  // the shoulder: held level for `round` of its run, then turning in to the neck
  const c1 = s.bodyEnd + run * s.round;
  const c2 = s.neckStart - run * 0.3;
  return [
    `M${FOOT + r} ${top}`,
    `L${s.bodyEnd} ${top}`,
    `C${c1} ${top} ${c2} ${MID - s.neck} ${s.neckStart} ${MID - s.neck}`,
    `L${LIP_START} ${MID - s.neck}`,
    `L${LIP_START} ${MID - s.lip}`,
    `Q${MOUTH} ${MID - s.lip} ${MOUTH} ${MID - s.neck}`,
    `L${MOUTH} ${MID + s.neck}`,
    `Q${MOUTH} ${MID + s.lip} ${LIP_START} ${MID + s.lip}`,
    `L${LIP_START} ${MID + s.neck}`,
    `L${s.neckStart} ${MID + s.neck}`,
    `C${c2} ${MID + s.neck} ${c1} ${bottom} ${s.bodyEnd} ${bottom}`,
    `L${FOOT + r} ${bottom}`,
    `Q${FOOT} ${bottom} ${FOOT} ${bottom - r}`,
    `L${FOOT} ${top + r}`,
    `Q${FOOT} ${top} ${FOOT + r} ${top}`,
    "Z",
  ].join(" ");
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The cork in the bottle: a still wine's plain cork stands a little out of the mouth; a sparkling wine's round head
 * sits on the foil. Both are centred on the middle line and end inside the box.
 */
export function corkIn(shape: BottleShape, sparkling: boolean): Box {
  if (sparkling) return { x: MOUTH - 8, y: MID - 16, w: 22, h: 32 };
  const neck = LYING[shape].neck;
  return { x: LIP_START - 4, y: MID - neck + 2, w: 26, h: (neck - 2) * 2 };
}

/** How far the cork turns on its way out (degrees, the arc's end), and where it is at the top of the arc. */
export const CORK_TURN = -80;
export const CORK_PEAK_AT = 0.6;
/** Where the popped cork comes to rest: its centre, above the neck and well inside the box. */
const LANDING = { x: 276, y: 36 } as const;
/** How high its centre goes at the top of the arc. */
const PEAK_Y = 20;

/**
 * The cork's flight from `cork` (where it sits) as translations of its centre: up to the top of the arc, then down
 * onto the neck, where it stays while the score is five (also when a five is opened again: the end of the flight is
 * where it is drawn).
 */
export function corkFlight(cork: Box): {
  peak: { x: number; y: number };
  land: { x: number; y: number };
} {
  const cx = cork.x + cork.w / 2;
  const cy = cork.y + cork.h / 2;
  const land = { x: LANDING.x - cx, y: LANDING.y - cy };
  return { peak: { x: land.x * 0.5, y: PEAK_Y - cy }, land };
}

/** The box a cork takes up after it moved by `by` and turned `degrees` about its centre. */
export function turnedBounds(cork: Box, by: { x: number; y: number }, degrees: number): Box {
  const a = (Math.abs(degrees) * Math.PI) / 180;
  const w = cork.w * Math.abs(Math.cos(a)) + cork.h * Math.abs(Math.sin(a));
  const h = cork.w * Math.abs(Math.sin(a)) + cork.h * Math.abs(Math.cos(a));
  const cx = cork.x + cork.w / 2 + by.x;
  const cy = cork.y + cork.h / 2 + by.y;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

const capital = (type: WineType) => `${type[0]!.toUpperCase()}${type.slice(1)}`;

/** The wine as it looks through clear glass: the kinds' own tints, sparkling a little paler and cooler than white. */
export const liquidOf = (type: WineType): string =>
  type === "sparkling" ? "#e2ddb4" : wineTints[`wine${capital(type)}` as keyof typeof wineTints];

/**
 * The empty part of the bottle: clear glass, so the wine stands out against it (the page's lightest paper in light,
 * the raised tone in dark, where the darkest would vanish into the sheet).
 */
export const emptyGlass = (scheme: "light" | "dark", colors: Palette): string =>
  scheme === "dark" ? colors.raised : colors.surface;

/** The line along the wine's surface, so the level reads where wine and glass are alike (pale sparkling, dark red). */
export const levelLine = (colors: Palette): string => colors.ink;

/** WCAG's contrast between two opaque `#rrggbb` colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/**
 * How well the wine's level reads: the edge between wine and empty glass, or, where those are too alike, the line
 * drawn along it, which has to stand apart from both.
 */
export function levelContrast(wine: string, glass: string, line: string): number {
  return Math.max(contrast(wine, glass), Math.min(contrast(line, glass), contrast(line, wine)));
}

/** A strip `width` wide whose right edge is a sine wave of `period` along its `height`, `from` points in. */
export function waveEdge(width: number, height: number, period: number, from = 0): string {
  const steps = Math.ceil(height / 3);
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const y = (height * i) / steps;
    const x = from + (width / 2) * (1 + Math.sin((2 * Math.PI * y) / period));
    d += `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return d;
}

/** The same strip filled from its left side to the wave. */
export const wavePath = (width: number, height: number, period: number, from = 0): string =>
  `M0 0L${waveEdge(width, height, period, from).slice(1)}L0 ${height.toFixed(2)}Z`;
