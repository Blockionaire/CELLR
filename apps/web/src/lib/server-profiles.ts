/**
 * Whether this deployment's server writes a new wine's AI profile by itself after an add (CELLR_AUTO_PROFILE; the
 * add's answer says `autoProfile: true`, docs/AUTO-PROFILE.md). Then this browser never asks for one by itself as
 * well (a single add, a Bulk Scan's queue): one of the two starts it, never both. Remembered for this page's life.
 */
let serverWrites = false;

export const serverWritesProfiles = (): boolean => serverWrites;

/** Told by every add's answer. */
export function noteAddAnswer(answer: { autoProfile?: boolean }): void {
  if (answer.autoProfile === true) serverWrites = true;
}
