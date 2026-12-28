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

/** Under a point apart is the same place. */
const same = (a: Spot, b: Spot) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1;

/**
 * One thing that glides: the wall in the page, or a card in the wall. Each knows only its place in its own parent, and
 * both run on the same curve from the same moment, so what a card seems to move is the sum of the two: its place in
 * the page. When the chips above the wall take another line while a filter gives the cards other places, no card
 * jumps by that line first.
 */
export class Glider {
  private readonly curve: (t: number) => number;
  private place: Spot | null = null;
  private going: { from: Spot; since: number } | null = null;

  constructor(curve: (t: number) => number) {
    this.curve = curve;
  }

  /** Where it is now, without a glide: a turned phone, another text size, Reduce Motion. */
  settle(now: Spot) {
    this.place = now;
  }

  /** Nothing is on its way any more. */
  stop() {
    this.going = null;
  }

  /**
   * It is at `now` from the next frame on, at `ms`: how far from there it starts, to be seen where it was. Null when it
   * did not move (or was not there before): a glide it is on goes on as it was.
   */
  to(now: Spot, ms: number, reach: number): Spot | null {
    const before = this.place;
    this.place = now;
    if (!before || same(before, now)) return null;
    const left = leftOf(
      this.going?.from ?? null,
      this.going ? ms - this.going.since : 0,
      this.curve,
    );
    const from = glideFrom(before, now, left, reach) ?? { x: 0, y: 0 };
    this.going = { from, since: ms };
    return from;
  }
}

/** Something whose place on screen can be read; a scroll moves both the same, so it drops out. */
interface Placed {
  getBoundingClientRect(): { x: number; y: number };
}

/** Where `view` is in the page that `top` is the first part of, however far that is scrolled. */
export function placeIn(top: Placed, view: Placed): Spot {
  const [from, at] = [top.getBoundingClientRect(), view.getBoundingClientRect()];
  return { x: at.x - from.x, y: at.y - from.y };
}
