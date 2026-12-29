import "server-only";
import { MIN_ATTEMPT_MS } from "./openai";

/**
 * The time of one label photo (a scan, or a Koopcheck photo), from the moment the route received the request. Two
 * attempts of the model may take 40 s each and the platform stops the route at `maxDuration` (60 s): a function stopped
 * there records no usage and gives no scan back (B9). So the model's time ends `LABEL_SETTLE_MS` earlier: an attempt
 * waits at most what is left, and one that no longer fits is not sent (`timeLeftMs`, openai.ts).
 */
/** The routes' own limit (`maxDuration`, a literal in each route; a test holds them to this). */
export const LABEL_ROUTE_MS = 60_000;
/**
 * Kept free at the end. Every second here is taken from slow readings that would still have worked, so it is what the
 * worst way out needs and no more: four small database writes one after the other (the usage, once more if that failed,
 * the scan given back, a batch's reading given back) at a second each, which is many times what one normally takes, and
 * one second for what our clock cannot see (the platform starting the function, the answer going out). A reading that
 * worked has the same time for its matching. If it still takes longer, the scan stays counted and the budget keeps the
 * hold: never more open.
 */
export const LABEL_SETTLE_MS = 5_000;
/** With less than this left the model is not asked at all: it could not answer, and the call would still be paid. */
export const MIN_LABEL_MS = MIN_ATTEMPT_MS;

/**
 * The milliseconds the model may still take, for a request received at `receivedAt` (`authed`'s, on the clock of
 * `performance.now()`; absent: now). `tick` is for tests only.
 */
export function labelTimeLeft(
  receivedAt?: number,
  tick: () => number = () => performance.now(),
): () => number {
  const until = (receivedAt ?? tick()) + LABEL_ROUTE_MS - LABEL_SETTLE_MS;
  return () => until - tick();
}
