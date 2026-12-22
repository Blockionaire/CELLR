import { mayHaveHappened } from "./errors";

/**
 * ONE WRITE, TRIED BY THE PERSON. The rules every cellar write follows (open a bottle, put one back, a tasting
 * note, a favourite, an edit), the scanner's rules for a save (README, "Scan, save and place: the choices"):
 *
 * - Nothing is sent again behind the person's back: a failure stays on the screen until they try again.
 * - One request at a time: a tap while one is on its way sends nothing, also after a reset.
 * - Once an attempt may have reached the server (no answer, a server error) the write stays "uncertain" until one
 *   succeeds: a later, definite refusal does not make the first attempt certain. The screen says that trying again
 *   is safe, and why.
 * - A refusal that only means "it was done already" (`settled`: the bottle was opened by the first try whose answer
 *   was lost) counts as done after an uncertain attempt, and is said as such.
 *
 * Plain TypeScript, no React: `useWrite` (hooks.ts) holds one in a screen's state, and the tests drive it directly.
 */
export type WriteState<R> =
  | { status: "idle" }
  | { status: "pending"; attempts: number; uncertain: boolean }
  | { status: "failed"; attempts: number; uncertain: boolean; error: unknown }
  | { status: "done"; attempts: number; result: R; repeated: boolean };

export interface WriteRunner<R> {
  state(): WriteState<R>;
  /**
   * Sends once, unless one is already on its way (then its own outcome is awaited, nothing more is sent).
   * `settled` reads a refusal that follows an uncertain attempt: a result means "it was done already".
   */
  run(send: () => Promise<R>, settled?: (error: unknown) => R | undefined): Promise<WriteState<R>>;
  /**
   * Back to the start, for a new write (the sheet opened again). A request still on its way is not forgotten: the
   * next `run` waits for it and sends nothing, and its outcome is no longer shown.
   */
  reset(): void;
}

export function createWriteRunner<R>(onChange?: (state: WriteState<R>) => void): WriteRunner<R> {
  let current: WriteState<R> = { status: "idle" };
  let inflight: Promise<WriteState<R>> | null = null;
  let generation = 0;
  const set = (next: WriteState<R>) => {
    current = next;
    onChange?.(next);
  };

  async function attempt(
    send: () => Promise<R>,
    settled: ((error: unknown) => R | undefined) | undefined,
  ): Promise<WriteState<R>> {
    const before = current;
    const attempts = before.status === "idle" ? 1 : before.attempts + 1;
    const uncertain = before.status === "failed" && before.uncertain;
    const mine = generation;
    set({ status: "pending", attempts, uncertain });
    let next: WriteState<R>;
    try {
      next = { status: "done", attempts, result: await send(), repeated: false };
    } catch (error) {
      const already = uncertain ? settled?.(error) : undefined;
      next =
        already !== undefined
          ? { status: "done", attempts, result: already, repeated: true }
          : { status: "failed", attempts, uncertain: uncertain || mayHaveHappened(error), error };
    }
    if (mine === generation) set(next);
    return next;
  }

  return {
    state: () => current,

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
