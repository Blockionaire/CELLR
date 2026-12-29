import type { AddBottlesResult } from "@cellr/domain";

/**
 * The wines for which the server really started writing the profile after the add (its answer said
 * `profileWriting: true`, CELLR_AUTO_PROFILE). Remembered with the moment that answer came, in memory for this run of
 * the app only, so the wine's page can read the profile again for a while (@cellr/domain `serverProfileWaitMs`)
 * instead of waiting for a pull to refresh. Vintage ids and times only; talks to no server itself.
 */
const since = new Map<string, number>();

/** Notes what an add answered; gives the answer back unchanged. */
export function noteServerProfile<
  T extends Pick<AddBottlesResult, "vintageId" | "autoProfile" | "profileWriting">,
>(answer: T, now: number = Date.now()): T {
  if (answer.profileWriting === true) since.set(answer.vintageId, now);
  return answer;
}

/** When the server began writing this wine's profile itself, as far as this run knows; null when it did not. */
export const serverProfileSince = (vintageId: string): number | null =>
  since.get(vintageId) ?? null;

/** The profile landed, or the wait is over: nothing is read again for it. */
export const forgetServerProfile = (vintageId: string): void => void since.delete(vintageId);
