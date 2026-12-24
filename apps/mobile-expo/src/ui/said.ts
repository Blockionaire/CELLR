/**
 * What a page says after a sheet closes, and how the "saved" banner times it, apart from React Native so it runs
 * under Node. A real save is a banner that comes and goes (`kind: "saved"`); "nothing has changed" or "it had left
 * already" is not a success and stays a Notice in the page (`kind: "note"`). Each outcome is its own object, so the
 * same words twice start the banner afresh.
 */
export interface Said {
  text: string;
  kind: "saved" | "note";
  /** A small drawing beside a banner's words that plays once, instead of the check: a bottle that was opened. */
  flourish?: "uncork";
  /** One thing to do about it, on the banner itself: Undo. */
  action?: { label: string; onPress: () => void };
}

export const saved = (text: string, more: Pick<Said, "flourish" | "action"> = {}): Said => ({
  text,
  kind: "saved",
  ...more,
});
export const noted = (text: string): Said => ({ text, kind: "note" });

/** What VoiceOver hears of a banner: the words, and that there is something to do about it. */
export const spoken = (said: Said): string =>
  said.action ? `${said.text} ${said.action.label}.` : said.text;

/** The banner's part of an outcome: a real save only. */
export const bannerOf = (said: Said | null): Said | null => (said?.kind === "saved" ? said : null);
/** The page's part: everything else, as a Notice. */
export const noteOf = (said: Said | null): string | null =>
  said?.kind === "note" ? said.text : null;

/** How long a saved banner stays before it goes by itself, and with something to do on it: the web's times. */
export const BANNER_MS = 3500;
export const ACTION_MS = 8000;
export const bannerMs = (said: Said): number => (said.action ? ACTION_MS : BANNER_MS);

/** How far the banner's shadow (`shadows.overlay`, which falls down) reaches above it, with room to spare. */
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
  private leaving = false;

  constructor(private readonly host: BannerHost) {}

  show(said: Said, stays: boolean) {
    this.cancel();
    this.current = said;
    this.leaving = false;
    this.host.fadeIn();
    if (!stays) this.timer = this.host.setTimer(() => this.hide(), bannerMs(said));
  }

  /** It goes: by itself after the wait, or at a tap. */
  hide() {
    const mine = this.current;
    if (mine === null || this.leaving) return;
    this.leaving = true;
    this.clear();
    this.host.fadeOut((finished) => {
      if (finished && this.current === mine) {
        this.current = null;
        this.host.gone();
      }
    });
  }

  /** Its button: does it once, however often it is tapped while the banner leaves. */
  act() {
    const action = this.leaving ? undefined : this.current?.action;
    if (!action) return;
    this.hide();
    action.onPress();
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
