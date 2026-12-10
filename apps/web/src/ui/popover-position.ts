/**
 * Design System 2.0: where a menu or a tooltip goes. Both use the browser's Popover API (top layer, light dismiss,
 * Escape: all the browser's own, and nothing is injected into <head>, which the Content Security Policy would
 * block). The browser does not place a popover beside its button in every browser yet (CSS anchor positioning), so
 * this small function does: under or above the anchor, whichever has room, aligned to one of its edges.
 *
 * It writes `top`, `left` and `translate` on the element (the CSS Object Model, not a `<style>`), and leaves
 * `transform` free for the opening animation.
 */
export type Align = "start" | "center" | "end";

export const popoverSupported = () =>
  typeof HTMLElement !== "undefined" && "popover" in HTMLElement.prototype;

export function placePopover(
  anchor: HTMLElement,
  popover: HTMLElement,
  options: {
    align?: Align;
    prefer?: "below" | "above";
    gap?: number;
    estimatedHeight?: number;
  } = {},
) {
  const { align = "end", prefer = "below", gap = 6, estimatedHeight = 0 } = options;
  const box = anchor.getBoundingClientRect();
  const height = popover.offsetHeight || estimatedHeight;
  const roomBelow = window.innerHeight - box.bottom - gap;
  const roomAbove = box.top - gap;
  const below =
    prefer === "below" ? roomBelow >= height || roomBelow >= roomAbove : roomAbove < height;
  const x = align === "start" ? box.left : align === "end" ? box.right : box.left + box.width / 2;
  const shiftX = align === "start" ? "0" : align === "end" ? "-100%" : "-50%";
  popover.style.left = `${Math.round(x)}px`;
  popover.style.top = `${Math.round(below ? box.bottom + gap : box.top - gap)}px`;
  popover.style.translate = `${shiftX} ${below ? "0" : "-100%"}`;
  popover.style.setProperty(
    "--ds-origin",
    `${below ? "top" : "bottom"} ${align === "start" ? "left" : align === "end" ? "right" : "center"}`,
  );
}
