/**
 * WAITING FOR A PROFILE THE SERVER WRITES ITSELF (CELLR_AUTO_PROFILE). An add answered `autoProfile: true`: the
 * server may write the wine's profile after the answer, within its route's limit of five minutes. A screen that
 * shows the wine reads the profile again on this schedule, and only while it is on screen: often in the first
 * minute (most profiles land then), calmer after it, and not at all after `SERVER_PROFILE_WAIT_MS`. Then the wine
 * is like any other without a profile: the person can ask for it.
 */

/** How long a profile the server writes is waited for, from the add's answer: the server's route limit. */
export const SERVER_PROFILE_WAIT_MS = 5 * 60_000;

/** Within the first minute a profile is read again this often. */
export const SERVER_PROFILE_FIRST_MS = 3_000;

/** After the first minute, this often. */
export const SERVER_PROFILE_LATER_MS = 10_000;

/** How long until the next read, `elapsedMs` after the add's answer; null once the wait is over. */
export function serverProfileWaitMs(elapsedMs: number): number | null {
  if (!Number.isFinite(elapsedMs) || elapsedMs >= SERVER_PROFILE_WAIT_MS) return null;
  return elapsedMs < 60_000 ? SERVER_PROFILE_FIRST_MS : SERVER_PROFILE_LATER_MS;
}

/** Whether a profile the server writes is still waited for, `elapsedMs` after the add's answer. */
export const serverProfileAwaited = (elapsedMs: number): boolean =>
  serverProfileWaitMs(elapsedMs) !== null;
