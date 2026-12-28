import { SessionEndedError, SignedOutError } from "../auth/tokens";
import { ApiError, NotSentError } from "./client";

/**
 * ONE WRITE, TRIED BY THE PERSON: the one runner behind every screen that changes something on the server. The
 * cellar's sheets (features/cellar/write.ts) and the places' screens and onboarding (features/places/writes.ts) use
 * it through small adapters that keep their own shapes. It keeps the stricter rule wherever those two differed:
 *
 * 1. NEVER SENT TWICE BEHIND THE PERSON'S BACK. One request at a time: a call while one is on its way sends nothing
 *    and gets that request's own outcome, also after a reset (the places adapter refuses such a call instead). A
 *    failure is handed back and stays until the person tries again; nothing is retried by itself.
 * 2. UNCERTAIN STAYS UNCERTAIN. Once an attempt may have reached the server (`mayHaveHappened`: no answer, a cut-off
 *    answer, a server error), the write stays uncertain until one succeeds or it is reset: a later, definite refusal
 *    does not make the first attempt certain.
 * 3. "DONE ALREADY" AFTER AN UNCERTAIN ATTEMPT IS DONE. `settled` reads a refusal that follows an uncertain attempt;
 *    a result means the first try went through (the bottle was opened by the try whose answer was lost). At the first
 *    attempt the same refusal is a plain refusal: nothing was sent before.
 * 4. A WRITE BELONGS TO WHOM IT STARTED FOR. When it fails because the session ended or changed hands (`sessionGone`:
 *    the API client refuses an answer of an ended generation, api/client.ts), or `current()` says its screen, person
 *    or household is gone, it is dropped: nothing is shown, the state goes back to idle.
 * 5. A REFRESH IS NOT THE WRITE. After a write that went through, `refresh` (refreshAfterChange) runs; when it fails,
 *    the write still counts as done (its answers stay marked as old, and the screen's own query shows the error).
 *
 * The idempotency key of a bottle add is not here: it belongs to the scan in progress (scan/store.ts), so that a
 * wipe removes it with the scan. The writes run here are safe to send again by the API's own rules (an open that
 * expects its state, a PUT or PATCH of absolute values, a move to the same spot, a unique place name).
 *
 * Plain TypeScript, no React: the screens' hooks hold one, and the tests drive it directly.
 */

export type WriteState<R> =
  | { status: "idle" }
  | { status: "pending"; attempts: number; uncertain: boolean }
  | { status: "failed"; attempts: number; uncertain: boolean; error: unknown }
  | { status: "done"; attempts: number; result: R; repeated: boolean };

/** What one `run` came to. `dropped`: the person, session or screen it was for is gone; nothing is shown. */
export type WriteOutcome<R> =
  Extract<WriteState<R>, { status: "failed" | "done" }> | { status: "dropped" };

export interface WriteRunner<R> {
  state(): WriteState<R>;
  /** Whether a request is on its way. */
  busy(): boolean;
  /**
   * Sends once, unless one is already on its way (then its own outcome is awaited, and nothing more is sent).
   * `settled` reads a refusal that follows an uncertain attempt: a result means "it was done already".
   */
  run(
    send: () => Promise<R>,
    settled?: (error: unknown) => R | undefined,
  ): Promise<WriteOutcome<R>>;
  /**
   * Back to the start, for a new write. A request still on its way is not forgotten: the next `run` waits for it and
   * sends nothing, and its outcome is no longer shown.
   */
  reset(): void;
}

export interface WriteRunnerOptions<R> {
  /** Told every state change (a screen's `setState`). */
  onChange?: (state: WriteState<R>) => void;
  /** Run after a write that went through; its failure is ignored (rule 5). */
  refresh?: () => Promise<void>;
  /** Whether the screen, person and household the runner was made for are still the ones on screen (rule 4). */
  current?: () => boolean;
}

/**
 * Whether a failed WRITE may still have happened on the server: no answer came (`NETWORK`, which the client also
 * uses for a success whose body was cut off), or the server failed half-way or was cut off by the hosting platform
 * (`INTERNAL`: every answer that is not in our own words, client.ts). Anything else (our 409, 403, 404, 422, 429) is a
 * definite "no", and nothing was changed; and so is a write the app itself did not send (`NotSentError`).
 */
export function mayHaveHappened(error: unknown): boolean {
  if (error instanceof NotSentError) return false;
  return error instanceof ApiError && (error.code === "NETWORK" || error.code === "INTERNAL");
}

/**
 * Whether a write's outcome is still open: on its way, or tried and possibly done. A sheet that is closed and opened
 * again goes on with such a write instead of starting afresh.
 */
export const unsettled = (state: WriteState<unknown>): boolean =>
  state.status === "pending" || (state.status === "failed" && state.uncertain);

/** The session ended or changed hands while the write was on its way (api/client.ts, auth/tokens.ts). */
export const sessionGone = (error: unknown): boolean =>
  error instanceof SignedOutError || error instanceof SessionEndedError;

export function createWrite<R>(options: WriteRunnerOptions<R> = {}): WriteRunner<R> {
  const { onChange, refresh, current = () => true } = options;
  let state: WriteState<R> = { status: "idle" };
  let inflight: Promise<WriteOutcome<R>> | null = null;
  /** Goes up on every reset: an outcome of before is no longer shown. */
  let generation = 0;
  const set = (next: WriteState<R>) => {
    state = next;
    onChange?.(next);
  };

  async function attempt(
    send: () => Promise<R>,
    settled: ((error: unknown) => R | undefined) | undefined,
  ): Promise<WriteOutcome<R>> {
    const before = state;
    const attempts = before.status === "idle" ? 1 : before.attempts + 1;
    const uncertain = before.status === "failed" && before.uncertain;
    const mine = generation;
    set({ status: "pending", attempts, uncertain });
    let outcome: WriteOutcome<R>;
    try {
      outcome = { status: "done", attempts, result: await send(), repeated: false };
    } catch (error) {
      const already = uncertain && !sessionGone(error) && current() ? settled?.(error) : undefined;
      outcome =
        sessionGone(error) || !current()
          ? { status: "dropped" }
          : already !== undefined
            ? { status: "done", attempts, result: already, repeated: true }
            : { status: "failed", attempts, uncertain: uncertain || mayHaveHappened(error), error };
    }
    if (outcome.status === "done") {
      await refresh?.().catch(() => undefined);
      if (!current()) outcome = { status: "dropped" };
    }
    if (mine === generation) set(outcome.status === "dropped" ? { status: "idle" } : outcome);
    return outcome;
  }

  return {
    state: () => state,
    busy: () => inflight !== null,
    run(send, settled) {
      if (inflight) return inflight;
      const work = attempt(send, settled).finally(() => {
        if (inflight === work) inflight = null;
      });
      inflight = work;
      return work;
    },
    reset() {
      generation += 1;
      set({ status: "idle" });
    },
  };
}
