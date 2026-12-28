/**
 * A BOTTLE SLIDES INTO ITS SPOT, after it was added there or moved there: the one movement of the 3D view
 * (rack3d/rack-3d-view.tsx) and, in its own flat way, of the racks (spot-map.tsx). It glides in from in front of its
 * spot, turns a little on the way and settles with a soft click in the hand. Several at once go one after another,
 * quickly, all of them within ALL_WITHIN; more than MOST_SLIDING are simply there, with one click. Plain TypeScript, so
 * its rules are tested without a phone (slide-model.test.ts).
 */

/** How long one bottle takes to glide in and settle. */
export const SLIDE_SECONDS = 0.6;
/** Every bottle of one add has settled by then, however many. */
export const ALL_WITHIN = 1.5;
/** More than this many arriving at once (a whole import) do not move: they are there, with one click. */
export const MOST_SLIDING = 24;
/** The longest wait between two bottles: a few in a row follow each other like steps. */
const MOST_GAP = 0.16;
/** Clicks closer together than this run into one buzz: then only the last bottle clicks. */
const CLICK_GAP = 0.1;

/** The wait between one bottle's start and the next one's, for `count` bottles. */
export function slideGap(count: number): number {
  if (count <= 1) return 0;
  return Math.min(MOST_GAP, (ALL_WITHIN - SLIDE_SECONDS) / (count - 1));
}

/** When each of `count` bottles starts to slide (seconds); empty when they are too many to move. */
export function slideStarts(count: number): number[] {
  if (count <= 0 || count > MOST_SLIDING) return [];
  const gap = slideGap(count);
  return Array.from({ length: count }, (_, i) => i * gap);
}

/** Whether the bottle at `index` of `count` clicks as it settles: each, or only the last when they come quickly. */
export const clicks = (index: number, count: number): boolean =>
  index === count - 1 || slideGap(count) >= CLICK_GAP;

/** In what order bottles slide in: shelf by shelf from the top, left to right, as the eye reads a rack. */
export const slideOrder = <T extends { row: number; col: number }>(spots: readonly T[]): T[] =>
  [...spots].sort((a, b) => a.row - b.row || a.col - b.col);

/** One bottle's place on its way in, at `progress` 0 (it starts) to 1 (settled). */
export interface SlidePose {
  /** How far in front of its spot, as a part of a bottle's length (a little below 0 as it settles: it is pushed home). */
  out: number;
  /** How far it is turned about its own length (radians): a little at first, none once settled. */
  roll: number;
  /** Its size: it comes in a touch smaller and is itself before it reaches its spot. */
  scale: number;
  /** How far its gold has gone into its own colours (a bottle put in a lit ghost's spot): 0 gold, 1 itself. */
  colour: number;
}

/** How far in front of its spot a bottle starts, in bottle lengths. */
export const SLIDE_OUT = 0.9;
/** How far it is turned at the start (about 23°). */
export const SLIDE_ROLL = 0.4;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
/** Out quickly, with a small push past the end that comes back: it is set down, not stopped dead. */
const easeOutBack = (t: number) => {
  // a push of about 2% of the way: well inside the room a spot has behind its bottle
  const s = 0.8;
  const u = t - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
};
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

export function slidePose(progress: number): SlidePose {
  const p = clamp01(progress);
  if (p >= 1) return { out: 0, roll: 0, scale: 1, colour: 1 };
  return {
    out: SLIDE_OUT * (1 - easeOutBack(p)),
    roll: SLIDE_ROLL * (1 - easeOutCubic(p)),
    scale: 0.88 + 0.12 * easeOutCubic(clamp01(p * 3)),
    colour: easeOutCubic(p),
  };
}

/** One bottle on its way in. `t` is seconds since its turn began: below 0 it waits, unseen; from SLIDE_SECONDS it is home. */
export interface Slide {
  bottleId: string;
  t: number;
  /** It came to the spot whose ghost was tapped: it starts in that gold. */
  gold: boolean;
  /** It clicks as it settles. */
  click: boolean;
}

/** The slides for these bottles, in the order given: each waits for its turn. Empty when they are too many. */
export function startSlides(bottles: readonly { bottleId: string; gold: boolean }[]): Slide[] {
  const starts = slideStarts(bottles.length);
  return starts.map((start, i) => ({
    bottleId: bottles[i]!.bottleId,
    t: 0 - start, // never -0
    gold: bottles[i]!.gold,
    click: clicks(i, bottles.length),
  }));
}

/**
 * The slides `dt` seconds later: what is still on its way, and how many clicks are due now (each bottle that settled in
 * this step and clicks).
 */
export function stepSlides(
  slides: readonly Slide[],
  dt: number,
): { slides: Slide[]; clicks: number } {
  let due = 0;
  const next: Slide[] = [];
  for (const s of slides) {
    const t = s.t + dt;
    if (t >= SLIDE_SECONDS) {
      if (s.click) due += 1;
    } else next.push({ ...s, t });
  }
  return { slides: next, clicks: due };
}

/** How far a slide has come, 0 to 1; below 0 while it waits for its turn. */
export const slideProgress = (s: Slide): number => s.t / SLIDE_SECONDS;

/** A bottle as the 3D view has it in its spot. */
interface InSpot {
  bottleId: string;
  row: number;
  col: number;
}

const keyOf = (b: { row: number; col: number }) => `${b.row}:${b.col}`;

/**
 * What the 3D view does with the bottles this phone just put in its place (`landed`, taken from api/landings.ts): the
 * slides to start (none under Reduce Motion or for a whole import: then they are simply there, with one click now),
 * whether the spot whose ghost was tapped (`wanted`, "row:col") now has its bottle, which starts in that gold, and
 * whether to click at once. A bottle on display is not slid.
 */
export function arriving(
  bottles: readonly InSpot[],
  landed: ReadonlySet<string>,
  {
    wanted,
    onDisplay,
    reduced,
  }: { wanted: string | null; onDisplay: string | null; reduced: boolean },
): { slides: Slide[]; wantedMet: boolean; clickNow: boolean } {
  const came = slideOrder(
    bottles.filter((b) => landed.has(b.bottleId) && b.bottleId !== onDisplay),
  ).map((b) => ({ bottleId: b.bottleId, gold: wanted !== null && keyOf(b) === wanted }));
  const wantedMet = came.some((c) => c.gold);
  if (came.length === 0) return { slides: [], wantedMet, clickNow: false };
  if (reduced || came.length > MOST_SLIDING) return { slides: [], wantedMet, clickNow: true };
  return { slides: startSlides(came), wantedMet, clickNow: false };
}

/** The slides with this bottle's ended: it was taken out on its way in, and stands on display from where it was. */
export const withoutSlide = (slides: readonly Slide[], bottleId: string): Slide[] =>
  slides.filter((s) => s.bottleId !== bottleId);

/**
 * Whether the tapped spot is still waited for. Not when a bottle that is not this phone's lies there (somebody else's,
 * meanwhile: it is drawn as it is), nor once its sheet has closed without this phone putting a bottle there (`cameTo`:
 * whether a write of this phone just did): a bottle that comes to it later some other way is not the one asked for.
 */
export function stillWanted(
  wanted: string | null,
  {
    bottles,
    slides,
    sheetOpen,
    cameTo,
  }: {
    bottles: readonly InSpot[];
    slides: readonly Slide[];
    sheetOpen: boolean;
    cameTo: (spot: string) => boolean;
  },
): string | null {
  if (!wanted) return null;
  const other = bottles.some(
    (b) => keyOf(b) === wanted && !slides.some((s) => s.bottleId === b.bottleId),
  );
  if (other) return null;
  if (!sheetOpen && !slides.some((s) => s.gold) && !cameTo(wanted)) return null;
  return wanted;
}
