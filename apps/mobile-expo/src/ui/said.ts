/**
 * What a page says after a sheet closes, and how the "saved" banner times it, apart from React Native so it runs
 * under Node. A real save is a banner that comes and goes (`kind: "saved"`); "nothing has changed" or "it had left
 * already" is not a success and stays a Notice in the page (`kind: "note"`). Each outcome is its own object, so the
 * same words twice start the banner afresh.
 */
export interface Said {
  text: string;
  kind: "saved" | "note";
}

export const saved = (text: string): Said => ({ text, kind: "saved" });
export const noted = (text: string): Said => ({ text, kind: "note" });

/** The banner's part of an outcome: a real save only. */
export const bannerOf = (said: Said | null): Said | null => (said?.kind === "saved" ? said : null);
/** The page's part: everything else, as a Notice. */
export const noteOf = (said: Said | null): string | null =>
  said?.kind === "note" ? said.text : null;

/** How long a saved banner stays before it goes by itself. */
export const BANNER_MS = 3500;

/** What the banner's shadow reaches past its own edge (0 6px 18px), with room to spare. */
export const BANNER_SHADOW = 32;

/**
 * How far down the banner waits, out of sight: the distance to the screen's edge (`bottom`), its own measured height
 * (`tall`, so two or three lines at the largest text size go out of sight too) and its shadow. Before it has been
 * measured, the screen's height (`screen`): never in sight, whatever it holds.
 */
export const bannerAway = (bottom: number, tall: number | null, screen: number): number =>
  bottom + (tall ?? screen) + BANNER_SHADOW;

/** What the banner needs from the outside world: its fade, a timer, and a way to say it has gone. */
export interface BannerHost {
  fadeIn(): void;
  /** Calls `done(finished)` at the end; `finished` is false when the fade was stopped. */
  fadeOut(done: (finished: boolean) => void): void;
  stop(): void;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(timer: unknown): void;
  gone(): void;
}

/**
 * One banner's life: in, a wait, out, gone. A new outcome stops whatever ran before (a fade-out that is stopped
 * never says "gone", so it cannot wipe the outcome that replaced it). With VoiceOver on it stays until it is tapped
 * or replaced: the words are there to be found again after the sheet's closing has been spoken.
 */
export class BannerRun {
  private current: Said | null = null;
  private timer: unknown = null;

  constructor(private readonly host: BannerHost) {}

  show(said: Said, stays: boolean) {
    this.cancel();
    this.current = said;
    this.host.fadeIn();
    if (!stays) this.timer = this.host.setTimer(() => this.hide(), BANNER_MS);
  }

  /** It goes: by itself after the wait, or at a tap. */
  hide() {
    const mine = this.current;
    if (mine === null) return;
    this.clear();
    this.host.fadeOut((finished) => {
      if (finished && this.current === mine) {
        this.current = null;
        this.host.gone();
      }
    });
  }

  /** VoiceOver came on: the banner stays until it is tapped or replaced. */
  keep() {
    this.clear();
  }

  /** The outcome was replaced, or the banner went away: nothing that was running may finish. */
  cancel() {
    this.clear();
    this.current = null;
    this.host.stop();
  }

  private clear() {
    if (this.timer !== null) this.host.clearTimer(this.timer);
    this.timer = null;
  }
}
