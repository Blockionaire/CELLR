import "server-only";
import { MIN_REPAIR_MS } from "./openai";

/**
 * The time of one label photo (a scan, or a Koopcheck photo), from the route's start. Two attempts of the model may
 * take 40 s each and the platform stops the route at `maxDuration` (60 s): a function stopped there records no usage
 * and gives no scan back (B9). So the model's time ends `LABEL_SETTLE_MS` earlier: an attempt waits at most what is
 * left, and a repair that no longer fits is not started (`timeLeftMs`, openai.ts).
 */
/** The routes' own limit (`maxDuration`, a literal in each route; a test holds them to this). */
export const LABEL_ROUTE_MS = 60_000;
/** Kept free at the end: the usage is recorded, the scan given back or the reading matched. */
export const LABEL_SETTLE_MS = 10_000;
/** With less than this left the model is not asked at all: it could not answer, and the call would still be paid. */
export const MIN_LABEL_MS = MIN_REPAIR_MS;

/** Starts the clock now; answers the milliseconds the model may still take. `tick` is for tests only. */
export function labelTimeLeft(tick: () => number = () => performance.now()): () => number {
  const until = tick() + LABEL_ROUTE_MS - LABEL_SETTLE_MS;
  return () => until - tick();
}
