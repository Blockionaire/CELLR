/** Swiping a row to star it (swipe-favorite.tsx): how far the row follows, and when letting go counts. */

/** How far the finger goes before letting go stars the wine: the web's 88. */
export const SWIPE_AT = 88;
/** The finger must first go this far to the right, and hardly up or down, before a touch is a swipe and not a scroll. */
export const SWIPE_START = 14;
export const SWIPE_SLANT = 10;
/** Past `SWIPE_AT` the row holds back: it follows a third of the way. */
const GIVE = 0.33;

/** Where the row is for a finger that went `dx` to the right since the touch began; never to the left. */
export function rowAt(dx: number): number {
  const went = Math.max(0, dx - SWIPE_START);
  return went <= SWIPE_AT ? went : SWIPE_AT + (went - SWIPE_AT) * GIVE;
}

/** Whether letting go here stars (or un-stars) the wine. */
export const isArmed = (dx: number): boolean => dx - SWIPE_START >= SWIPE_AT;
