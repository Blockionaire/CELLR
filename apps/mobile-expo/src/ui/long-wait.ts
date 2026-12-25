/**
 * When a wait is said to VoiceOver, apart from React Native so it runs under Node (ui/loading.tsx, ui/boot.tsx). Most
 * loads are over before anyone could hear about them, so only one that lasts is said; and once, however many parts of
 * a page are waiting together, until nothing waits any more.
 */
export const LONG_WAIT_MS = 1000;

export interface WaitTimers {
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(timer: unknown): void;
}

export class LongWaits {
  private waiting = 0;
  private told = false;

  constructor(
    private readonly say: (label: string) => void,
    private readonly timers: WaitTimers,
  ) {}

  /** Something named `label` started to load; call what it returns when that is over. */
  begin(label: string): () => void {
    this.waiting += 1;
    const timer = this.timers.setTimer(() => {
      if (this.told) return;
      this.told = true;
      this.say(label);
    }, LONG_WAIT_MS);
    let over = false;
    return () => {
      if (over) return;
      over = true;
      this.timers.clearTimer(timer);
      this.waiting -= 1;
      if (this.waiting === 0) this.told = false;
    };
  }
}
