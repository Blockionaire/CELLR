import { createWrite, type WriteState } from "../../api/write-runner";

/**
 * ONE WRITE, TRIED BY THE PERSON, as the cellar's sheets hold it (open a bottle, put one back, a tasting note, a
 * favourite, an edit). The rules are the app's one write runner's (api/write-runner.ts), with the scanner's rules
 * for a save (README, "Scan, save and place: the choices"):
 *
 * - Nothing is sent again behind the person's back: a failure stays on the screen until they try again.
 * - One request at a time: a tap while one is on its way sends nothing, also after a reset.
 * - Once an attempt may have reached the server (no answer, a server error) the write stays "uncertain" until one
 *   succeeds: a later, definite refusal does not make the first attempt certain. The screen says that trying again
 *   is safe, and why.
 * - A refusal that only means "it was done already" (`settled`: the bottle was opened by the first try whose answer
 *   was lost) counts as done after an uncertain attempt, and is said as such.
 * - A write whose session ended or changed hands while it was on its way shows nothing: the state goes back to idle
 *   (and `run` answers idle), never a failure of the person before.
 *
 * `useWrite` (hooks.ts) holds one in a screen's state, and the tests drive it directly.
 */
export type { WriteState } from "../../api/write-runner";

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

const IDLE = { status: "idle" } as const;

export function createWriteRunner<R>(onChange?: (state: WriteState<R>) => void): WriteRunner<R> {
  const write = createWrite<R>(onChange ? { onChange } : {});
  return {
    state: write.state,
    async run(send, settled) {
      const outcome = await write.run(send, settled);
      return outcome.status === "dropped" ? IDLE : outcome;
    },
    reset: write.reset,
  };
}
