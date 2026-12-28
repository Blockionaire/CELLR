/**
 * THE 3D VIEW ON THE PAGE: how finely it is drawn, and how the page scrolls to the card of a bottle taken out.
 */

/**
 * The most pixels per point the place is drawn with. A 3× phone would otherwise draw 2.25 times the pixels of 2× for a
 * picture that, of a rack in soft light, looks the same: more heat and battery for nothing.
 */
export const MAX_PIXEL_RATIO = 2;

/**
 * The GL view's own box inside the frame, `width` by `height` points on a screen of `ratio` pixels per point: as large
 * as the frame up to `MAX_PIXEL_RATIO`; beyond it smaller by `scale` and enlarged by as much (a transform about its
 * middle), so it fills the frame with fewer pixels. expo-gl's drawing buffer is the view's own size at the screen's
 * scale, so this is the only way to draw it with fewer.
 */
export function glBox(
  width: number,
  height: number,
  ratio: number,
): { width: number; height: number; left: number; top: number; scale: number } {
  const scale = ratio > MAX_PIXEL_RATIO ? ratio / MAX_PIXEL_RATIO : 1;
  const w = width / scale;
  const h = height / scale;
  return { width: w, height: h, left: (width - w) / 2, top: (height - h) / 2, scale };
}

/**
 * Multisampling per place: smooth edges on a place of everyday size; on a big one (its bottles drawn coarser, see
 * scene-model.ts `detail`) half, as the edges are small there anyway. iOS only; the default would be 4 for all.
 */
export const msaaFor = (detail: "full" | "light"): number => (detail === "full" ? 4 : 2);

/** Room left above and below the card when the page scrolls to it. */
export const CARD_MARGIN = 12;

/**
 * Where the page scrolls so that the card under a bottle just taken out is in view: no further than needed to show
 * all of it, never so far that its top goes out of view, and not at all when it is already in view (null).
 * `cardTop`, `cardHeight`: in the page's content; `offset`: how far the page is scrolled; `viewport`: its height.
 */
export function cardScroll(
  cardTop: number,
  cardHeight: number,
  offset: number,
  viewport: number,
): number | null {
  const bottom = cardTop + cardHeight + CARD_MARGIN;
  if (bottom <= offset + viewport && cardTop >= offset) return null;
  const top = cardTop - CARD_MARGIN;
  // above the screen: up to its top; below: just far enough to show all of it, its top never out of view
  return Math.max(0, cardTop < offset ? top : Math.min(bottom - viewport, top));
}
