/**
 * The first time someone has a wine's page before them, its bottle turns a little by itself, light gliding over its
 * glass, and swings back: a finger can do that too (tilt-stage.tsx). Once for each person (once-hint.ts), and only when
 * the bottle stands there: its picture has landed (ui/flight.tsx) and nothing lies over the page.
 *
 * Under Reduce Motion the bottle does not turn for a finger either, so there is nothing to tell; with VoiceOver on the
 * bottle is decoration. Neither uses the hint up: it comes when they are off.
 */

/** How long the bottle has stood there before it turns; and again if it could not be seen then. */
export const TURN_AFTER = 900;
/** How far it turns, in degrees, and how long it takes to get there (ms); then it swings back as from a finger. */
export const TURN_BY = 15;
export const TURN_MS = 620;

/** Whether the bottle may turn by itself on this page, as it is now. */
export const mayTurn = (page: {
  /** The page is in front. */
  inView: boolean;
  /** No picture is on its way here. */
  landed: boolean;
  reduced: boolean;
  screenReader: boolean;
}): boolean => page.inView && page.landed && !page.reduced && !page.screenReader;

/** Whether the bottle is on the screen whole. */
export const standsInSight = (top: number, height: number, screen: number): boolean =>
  height > 0 && top >= 0 && top + height <= screen;
