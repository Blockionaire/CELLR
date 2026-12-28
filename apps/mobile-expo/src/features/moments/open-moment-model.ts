/**
 * OPENING A BOTTLE, THE MOMENT, in numbers (docs/mobile/OPEN-MOMENT.md). Plain TypeScript, so its tests run under Node:
 * which version plays, when each part happens, and how the cork answers the finger.
 */

/**
 * - `full`: the bottle comes forward, the person pulls the cork (or it comes out by itself), the glass fills.
 * - `short`: another bottle soon after the last: the cork comes out by itself after a beat and the glass fills quickly.
 * - `still`: Reduce Motion: a still picture, faded in and out.
 */
export type MomentKind = "full" | "short" | "still";

/** A moment within this long of the last one is the short one: a second bottle at the same dinner is no wait. */
export const SHORT_WITHIN_MS = 10 * 60 * 1000;

export function momentKind({
  reduced,
  lastAt,
  now,
}: {
  reduced: boolean;
  /** When the last moment began (ms), or null: none since the app started. */
  lastAt: number | null;
  now: number;
}): MomentKind {
  if (reduced) return "still";
  return lastAt !== null && now - lastAt >= 0 && now - lastAt < SHORT_WITHIN_MS ? "short" : "full";
}

/** When each part happens, in ms. `waitFor`: how long the cork waits for a finger before it comes out by itself. */
export interface Timing {
  /** The bottle (or the still picture) comes in. */
  arrive: number;
  waitFor: number;
  /** The cork comes out by itself, from where the finger left it to the pop. */
  autoPull: number;
  /** From the pop: the bottle steps back and the glass fills. */
  pour: number;
  /** The full glass, before it goes on. */
  hold: number;
  /** Into the rating, or away. */
  leave: number;
}

export const TIMING: Record<MomentKind, Timing> = {
  full: { arrive: 450, waitFor: 1100, autoPull: 420, pour: 900, hold: 450, leave: 350 },
  short: { arrive: 180, waitFor: 120, autoPull: 260, pour: 520, hold: 200, leave: 300 },
  still: { arrive: 220, waitFor: 0, autoPull: 0, pour: 0, hold: 1000, leave: 220 },
};

/** From the start to the end when nobody touches it, in ms. */
export function untouchedLength(kind: MomentKind): number {
  const t = TIMING[kind];
  return t.arrive + t.waitFor + t.autoPull + t.pour + t.hold + t.leave;
}

// ---- The cork under the finger ----------------------------------------------------------------------------------

/** How far the cork can come up before it pops, in points on the screen. */
export const CORK_TRAVEL = 46;
/** The finger's pull, in points, at which the cork has come about two thirds of its way: it resists more and more. */
const RESIST = 70;
/** At this share of its way the cork pops. */
export const POP_AT = 0.86;
/** A fine tick of the hand each time the cork has come this share further. */
export const TICK_EVERY = 0.12;

/** Where the cork is (0 to CORK_TRAVEL points up) for a finger that has pulled `drag` points upwards. */
export function corkTravel(drag: number): number {
  if (drag <= 0) return 0;
  return CORK_TRAVEL * (1 - Math.exp(-drag / RESIST));
}

/** How far the cork has come of its way, 0 to 1. */
export const corkShare = (drag: number): number => corkTravel(drag) / CORK_TRAVEL;

/** Whether the cork pops at this pull. */
export const pops = (drag: number): boolean => corkShare(drag) >= POP_AT;

/** How many ticks the hand has felt at this pull: a new one is due when this grows. */
export const ticksAt = (drag: number): number =>
  Math.floor(Math.min(corkShare(drag), POP_AT) / TICK_EVERY);

// ---- The glass --------------------------------------------------------------------------------------------------

/** How full the glass is (0 to 1) at `ms` after the pop: poured fast at first, then softly to the top. */
export function pouredAt(ms: number, pour: number): number {
  if (pour <= 0 || ms >= pour) return 1;
  if (ms <= 0) return 0;
  return 1 - (1 - ms / pour) ** 2.2;
}

/** The sparkling wine's foam over the surface (0 to 1): it rises as it is poured, stands, and settles to a thin ring. */
export function foamAt(ms: number, pour: number): number {
  if (pour <= 0) return 0.25;
  const t = ms / pour;
  if (t <= 0) return 0;
  if (t < 0.6) return t / 0.6;
  if (t < 1.3) return 1;
  return Math.max(0.25, 1 - (t - 1.3) * 1.2);
}
