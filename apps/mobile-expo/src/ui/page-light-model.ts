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

type Lit = { canvas: string; pageGlow: string };

/**
 * The light as a view's own background, or null on paper. `top`: the page starts at the top of the screen, and the
 * light is the web's radial one. `bar`: it starts below a navigation bar that wears `barColour`; the light goes on from
 * that same colour, the same across the page, so no edge shows between them.
 */
export function pageLight(colors: Lit, under: "top" | "bar"): { backgroundImage: string } | null {
  const { rgb, alpha } = read(colors.pageGlow);
  if (alpha === 0) return null;
  if (under === "bar")
    return {
      backgroundImage: `linear-gradient(180deg, ${barColour(colors)} 0px, ${colors.canvas} ${LIGHT_REACH * UNDER_BAR}px)`,
    };
  const none = `rgba(${rgb.join(", ")}, 0)`;
  return {
    backgroundImage: `radial-gradient(120% ${LIGHT_REACH}px at 50% 0px, ${colors.pageGlow}, ${none} 100%)`,
  };
}

/** The colour of a navigation bar in the page's light: on paper the canvas itself. */
export const barColour = (colors: Lit): string => over(colors.pageGlow, colors.canvas, UNDER_BAR);
