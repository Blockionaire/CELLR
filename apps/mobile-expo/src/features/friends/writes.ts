import { ApiError } from "../../api/client";
import { createWrite, type WriteOutcome, type WriteState } from "../../api/write-runner";

/**
 * HOW THE FRIENDS SCREENS WRITE: through the app's one write runner (api/write-runner.ts: one at a time, never sent
 * again by the app, dropped when the person or the screen is gone), in the shape a list of people needs.
 *
 * 1. A write has a TARGET (this request, this friend). Another target starts afresh: that one may have gone through
 *    says nothing about the next, and its error does not stay on screen under someone else's name.
 * 2. "Not there (any more)" means the list on screen is old (they withdrew, someone answered on the web), so the
 *    lists are fetched again after that refusal too, not only after a write that went through.
 */
export interface FriendWriter<R> {
  busy(): boolean;
  run(
    target: string,
    send: () => Promise<R>,
    settled?: (error: unknown) => R | undefined,
  ): Promise<WriteOutcome<R> | { status: "refused" }>;
  reset(): void;
}

const notThere = (error: unknown) => error instanceof ApiError && error.code === "NOT_FOUND";

export function createFriendWriter<R>(options: {
  refresh: () => Promise<void>;
  current: () => boolean;
  onChange?: (state: WriteState<R>) => void;
}): FriendWriter<R> {
  const write = createWrite<R>(options);
  let last: string | null = null;
  return {
    busy: write.busy,
    reset: write.reset,
    async run(target, send, settled) {
      if (write.busy()) return { status: "refused" };
      if (last !== target) {
        if (last !== null) write.reset();
        last = target;
      }
      const outcome = await write.run(send, settled);
      if (outcome.status === "failed" && notThere(outcome.error))
        await options.refresh().catch(() => undefined);
      return outcome;
    },
  };
}

/** A repeat answered 404 after a try whose answer was lost: that try did it (a dismissed recommendation is gone). */
export const goneIsDone =
  <R>(result: R) =>
  (error: unknown): R | undefined =>
    notThere(error) ? result : undefined;
