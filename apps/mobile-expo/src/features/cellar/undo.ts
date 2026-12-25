import { createWriteRunner, type WriteRunner, type WriteState } from "./write";

/** One bottle that left the cellar, and how putting it back stands. */
export interface UndoState<T, R> {
  of: T;
  state: WriteState<R>;
  /** It is something to read (a failure to try again, "it was opened already"): a Notice in the page. */
  inPage: boolean;
}

interface Held<T, R> {
  of: T;
  runner: WriteRunner<R>;
  inPage: boolean;
}

const IDLE = { status: "idle" } as const;

/**
 * UNDO, ONE FOR EACH BOTTLE. A write runner gives a second call the outcome of the request that is still on its way
 * (write.ts), which is right for one bottle tapped twice and wrong for two bottles: the second would be told that it
 * is back while nothing was sent for it. So every bottle that leaves has a runner of its own, and one whose Undo may
 * have gone through keeps it, with its Notice, whatever leaves after it.
 *
 * Plain TypeScript, no React: the wine's page holds one (`useUndos` in hooks.ts), and the tests drive it directly.
 */
export class Undos<T extends { bottleId: string }, R> {
  private held: readonly Held<T, R>[] = [];

  constructor(private readonly onChange: (all: readonly UndoState<T, R>[]) => void = () => {}) {}

  all(): readonly UndoState<T, R>[] {
    return this.held.map(({ of, runner, inPage }) => ({ of, state: runner.state(), inPage }));
  }

  /** `of` has just left the cellar: its Undo starts afresh. The others' stay as they are. */
  start(of: T, inPage = false): void {
    const runner = createWriteRunner<R>(() => this.tell());
    this.held = [...this.without(of.bottleId), { of, runner, inPage }];
    this.tell();
  }

  /** Puts `of` back with `send`, once: while its own request is on its way, nothing more is sent. */
  async run(of: T, send: () => Promise<R>): Promise<WriteState<R>> {
    if (!this.find(of.bottleId)) this.start(of);
    return (this.find(of.bottleId) as Held<T, R>).runner.run(send);
  }

  /** What became of it is to be read in the page. */
  show(bottleId: string): void {
    this.held = this.held.map((h) => (h.of.bottleId === bottleId ? { ...h, inPage: true } : h));
    this.tell();
  }

  /** It is over: said, or no longer wanted. */
  over(bottleId: string): void {
    this.held = this.without(bottleId);
    this.tell();
  }

  private find = (bottleId: string) => this.held.find((h) => h.of.bottleId === bottleId);
  private without = (bottleId: string) => this.held.filter((h) => h.of.bottleId !== bottleId);
  private tell() {
    this.onChange(this.all());
  }
}

export const undoOf = <T extends { bottleId: string }, R>(
  all: readonly UndoState<T, R>[],
  bottleId: string | undefined,
): WriteState<R> => all.find((u) => u.of.bottleId === bottleId)?.state ?? IDLE;

/** Whether an Undo is on its way, `except` one the open sheet shows: until then no other bottle leaves. */
export const undoing = <T extends { bottleId: string }, R>(
  all: readonly UndoState<T, R>[],
  except?: string,
): boolean => all.some((u) => u.state.status === "pending" && u.of.bottleId !== except);
