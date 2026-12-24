/**
 * Where a card glides from when the search, a filter or the order gave it another place (glide.tsx). Pure, so the
 * rules are tested without a phone.
 */

export interface Spot {
  x: number;
  y: number;
}

/** The web's 280 ms for something that moves within a page. */
export const GLIDE_MS = 280;

/**
 * How far from its new place a card starts, so that it seems to leave the place it was seen in: `left` is what was
 * still to go of a glide that this one interrupts. A card from far away starts at most `reach` (a screen's height)
 * off: it comes in from the edge instead of flying past everything. Null when it stays where it is.
 */
export function glideFrom(before: Spot, now: Spot, left: Spot, reach: number): Spot | null {
  const x = before.x + left.x - now.x;
  const y = Math.max(-reach, Math.min(reach, before.y + left.y - now.y));
  return Math.abs(x) < 1 && Math.abs(y) < 1 ? null : { x, y };
}

/** What is left of a glide `ms` after it began, on the curve it runs on. */
export function leftOf(from: Spot | null, ms: number, curve: (t: number) => number): Spot {
  if (!from || ms >= GLIDE_MS) return { x: 0, y: 0 };
  const rest = 1 - curve(Math.max(0, ms) / GLIDE_MS);
  return { x: from.x * rest, y: from.y * rest };
}
