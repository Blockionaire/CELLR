/** The page's light (ui/page-light.tsx) in numbers. Plain TypeScript, so its test runs under Node. */

/** How far the light reaches down the page, in points: the web's `radial-gradient(120% 520px at 50% 0, …)`. */
export const LIGHT_REACH = 520;

/**
 * How strong the light is under a navigation bar, of its full strength. The bar takes the colour the light has about
 * where the bar ends (the web has no bar there), and the page goes on from exactly that colour.
 */
export const UNDER_BAR = 0.7;

export type Rgb = readonly [number, number, number];

/** `#rrggbb` or `rgba(r, g, b, a)`, the two forms the tokens use; `transparent` has no strength. */
export function read(colour: string): { rgb: Rgb; alpha: number } {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], alpha: 1 };
  }
  const found = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(colour);
  if (!found) return { rgb: [0, 0, 0], alpha: 0 };
  return { rgb: [Number(found[1]), Number(found[2]), Number(found[3])], alpha: Number(found[4]) };
}

/** `top` over `under`, at `share` of its own strength, as one solid colour. */
export function over(top: string, under: string, share = 1): string {
  const light = read(top);
  const page = read(under).rgb;
  const alpha = light.alpha * share;
  const mixed = page.map((c, i) => Math.round(c * (1 - alpha) + light.rgb[i]! * alpha));
  return `#${mixed.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** The colour of a navigation bar in the page's light: on paper the canvas itself. */
export const barColour = (colors: { canvas: string; pageGlow: string }): string =>
  over(colors.pageGlow, colors.canvas, UNDER_BAR);
