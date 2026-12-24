import type { WineType } from "@cellr/domain";
import { STAR_GAP } from "./forms";

/**
 * The rating bottle's arithmetic, apart from the drawing so it runs under Node: how far the wine reaches, how much
 * its surface moves, when the cork comes out and which wines have bubbles. The bottle lies on its side above the
 * stars, as wide as their row, so the wine reaches exactly as far as the stars are filled and ends under the finger.
 */

/** The highest score (five stars, scores are stars × 2). */
export const FULL = 10;

/** The row of stars under the bottle: each star's size and the space between two, and the row's whole width. */
export interface StarRow {
  size: number;
  gap: number;
  width: number;
}

/** A star's size, from the narrowest phone to the widest; between them it grows with the room. */
export const STAR_MIN = 40;
export const STAR_MAX = 56;

/**
 * The stars across the sheet's whole `width`, so the bottle above them can be as wide: a star grows with the room
 * (from STAR_MIN to STAR_MAX), the space between them takes the rest. Before the width is known, and on a phone too
 * narrow for that, the stars are as they were: 40 points, STAR_GAP apart.
 */
export function starRow(width: number): StarRow {
  const narrow = 5 * STAR_MIN + 4 * STAR_GAP;
  if (!(width > narrow)) return { size: STAR_MIN, gap: STAR_GAP, width: narrow };
  const size = Math.max(STAR_MIN, Math.min(STAR_MAX, width / 6.2));
  const gap = Math.max(STAR_GAP, (width - 5 * size) / 4);
  return { size, gap, width: 5 * size + 4 * gap };
}

/**
 * How far the wine reaches from the bottle's foot, in points: to the edge of the stars' fill below it, for a row of
 * five stars of `size` points `gap` apart (a whole star ends at its own edge, not in the gap after it).
 */
export function fillWidth(score: number | null, size: number, gap = STAR_GAP): number {
  if (score === null || !(size > 0)) return 0;
  const stars = Math.max(0, Math.min(5, score / 2));
  if (stars === 0) return 0;
  const whole = Math.ceil(stars) - 1;
  return whole * (size + gap) + (stars - whole) * size;
}

/** The surface of still wine: a slight curve, so it reads as liquid and not as a bar. */
export const SURFACE_REST = 0.4;

/**
 * How far the surface swings while a thumb drags the wine (`velocity` in points per second): faster is higher, up to
 * a full swing at about a quick flick. Under Reduce Motion the surface is still and straight.
 */
export function surfaceOf(velocity: number, reduced: boolean): number {
  if (reduced) return 0;
  const speed = Number.isFinite(velocity) ? Math.abs(velocity) : 0;
  return SURFACE_REST + (1 - SURFACE_REST) * Math.min(1, speed / 900);
}

/** The surface where it comes to rest: a slight curve, or straight under Reduce Motion. */
export const surfaceAtRest = (reduced: boolean): number => (reduced ? 0 : SURFACE_REST);

/** The cork comes out at a full five, as a small reward, and never under Reduce Motion. */
export const corkOut = (score: number | null, reduced: boolean): boolean =>
  !reduced && score !== null && score >= FULL;

/** Whether the cork has just come out (or gone back in), which earns a firmer tap only on the way out. */
export function corkChange(
  before: number | null,
  after: number | null,
  reduced: boolean,
): "out" | "in" | null {
  const was = corkOut(before, reduced);
  const is = corkOut(after, reduced);
  if (was === is) return null;
  return is ? "out" : "in";
}

/** Only sparkling wine has bubbles, only when things may move, and only once there is wine (a rating). */
export const bubbly = (type: WineType, reduced: boolean, rated: boolean): boolean =>
  type === "sparkling" && !reduced && rated;

/**
 * Who may stop the surface's wave: only the last coming to rest that was started, and only while no finger slides.
 * Anything that takes the surface over (a slide, a new glide, Reduce Motion) interrupts the spring before it ends, so
 * an earlier rest that is cut short neither stops a later one nor leaves the wave running for ever.
 */
export class Calm {
  private turn = 0;

  /** A new coming to rest begins; its number. */
  begin(): number {
    return ++this.turn;
  }

  /** Nothing comes to rest any more (Reduce Motion, the control went away). */
  end() {
    this.turn++;
  }

  /** Whether the rest numbered `turn`, now over (finished or cut short), stops the wave. */
  stops(turn: number, sliding: boolean): boolean {
    return turn === this.turn && !sliding;
  }
}
