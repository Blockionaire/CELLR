import { rack3d } from "@cellr/domain";

/**
 * The geometry of the 3D cellar lives in @cellr/domain (`rack3d`, packages/domain/src/rack-3d.ts), shared with the
 * iPhone app; it is named here as it always was, so every part of the web's 3D cellar reads it from this file. What
 * follows it, the showcase's
 * layout on the screen, is the web's own (its movement, `showcasePhases`, is shared too).
 */
export type StorageLook = rack3d.StorageLook;
export const {
  SLOT,
  BOTTLE_LENGTH,
  RACK_DEPTH,
  FRAME,
  FOV,
  SHAPES,
  lathePoints,
  radiusAt,
  capsulePoints,
  liquidPoints,
  GLASS,
  GLASS_TINT,
  GLASS_CLEAR,
  LIQUID,
  FOIL,
  STORAGE_LOOK,
  slotPosition,
  unitSize,
  CAMERA_AZIMUTH,
  CAMERA_ELEVATION,
  cameraDistance,
  SLIDE_OUT,
  showcasePhases,
  SHOWCASE_DEPTH,
} = rack3d;

// ---- The showcase: a bottle leaves its slot and stands on display -------------------------------------------

export type ShowcaseLayout = "side" | "top";

/** The details panel, in the numbers its CSS uses: beside the bottle on a wide screen, below it on a phone. */
export const PANEL = {
  /** Gap between the panel (and the bottle's space) and the edges of the view, px. */
  inset: 12,
  /** Wide screens: the panel is this wide, but at most `sideShare` of the view. */
  sideMaxPx: 416,
  sideShare: 0.46,
  /** Phones: the panel takes this share of the screen's height, from the bottom. */
  topShare: 0.46,
} as const;


/** The bottle's height to its widest diameter (the widest of the three shapes), to keep a tall bottle in a narrow space. */
const BOTTLE_SLENDERNESS = (2 * 0.46) / BOTTLE_LENGTH;

/**
 * Where the bottle stands on display, worked out on the screen: in the middle of the space the panel leaves free,
 * as tall as that space allows with a margin. The same for every rack, shelf and camera angle.
 * Returns the bottle's centre as fractions of the view (x: -0.5 left … 0.5 right, y: -0.5 bottom … 0.5 top) and
 * its height as a fraction of the view's height.
 *
 * @param safeTop the phone's status-bar inset in px (the view fills the whole screen there)
 */
export function showcaseFrame(
  layout: ShowcaseLayout,
  width: number,
  height: number,
  safeTop = 0,
): { x: number; y: number; fill: number } {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const { inset } = PANEL;
  const left = inset;
  let right = w - inset;
  let top = inset;
  let bottom = h - inset;
  let share: number;
  if (layout === "side") {
    right = w - inset - Math.min(PANEL.sideMaxPx, PANEL.sideShare * w) - inset;
    share = 0.8;
  } else {
    top = safeTop + inset;
    bottom = h * (1 - PANEL.topShare) - inset;
    share = 0.9;
  }
  const free = Math.max(1, bottom - top);
  // As tall as the free space allows, unless that would make it wider than the space is.
  const tall = Math.min(free * share, ((right - left) * 0.8) / BOTTLE_SLENDERNESS);
  return {
    x: (left + right) / 2 / w - 0.5,
    y: 0.5 - (top + bottom) / 2 / h,
    fill: tall / h,
  };
}

/** The panel sits beside the picture on screens at least this wide (px), below it underneath. */
export const SIDE_BY_SIDE_MIN_WIDTH = 720;
export const layoutFor = (width: number): ShowcaseLayout =>
  width >= SIDE_BY_SIDE_MIN_WIDTH ? "side" : "top";

/**
 * Breaks a name into at most `maxLines` lines no wider than `maxWidth`, by words, using the caller's
 * way of measuring text (a canvas in the browser, a counter in tests). A single word wider than the
 * line stays whole: the label shrinks its type instead of cutting words.
 */
export function wrapLines(
  text: string,
  measure: (s: string) => number,
  maxWidth: number,
  maxLines: number,
): string[] | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  lines.push(line);
  if (lines.length > maxLines) return null;
  return lines.every((l) => measure(l) <= maxWidth) ? lines : null;
}
