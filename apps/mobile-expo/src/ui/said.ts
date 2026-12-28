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

/** What a page has to say now: a Notice in it, and the banners, the first of which is on the screen. */
export interface Saying {
  note: Said | null;
  pills: readonly Said[];
}

export const NOTHING_SAID: Saying = { note: null, pills: [] };

/**
 * Something new to say. A banner with something to do on it (Undo) stays until it was used, dismissed or its time is
 * over: what comes meanwhile waits behind it. One without gives way at once to what comes after it.
 */
export function say(saying: Saying, said: Said): Saying {
  if (said.kind === "note") return { note: said, pills: saying.pills.filter((p) => p.action) };
  return { note: null, pills: front([...saying.pills, said]) };
}

/** `said` has left the screen: the next one comes. */
export const left = (saying: Saying, said: Said): Saying => ({
  ...saying,
  pills: front(saying.pills.filter((p) => p !== said)),
});

function front(pills: readonly Said[]): readonly Said[] {
  const first = pills.findIndex((p, i) => p.action !== undefined || i === pills.length - 1);
  return first > 0 ? pills.slice(first) : pills;
}

/**
 * What VoiceOver is to be told now, of what was not told yet: the banner on the screen, and what waits behind it with
 * nothing to do about it. One with a button is told when it comes to the front: before that the button on the screen
 * is another one's.
 */
export const toTell = (pills: readonly Said[], told: Pick<WeakSet<Said>, "has">): readonly Said[] =>
  pills.filter((p, i) => !told.has(p) && (i === 0 || !p.action));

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
  /** Now, in milliseconds, on a clock that only goes forward. */
  now(): number;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(timer: unknown): void;
  gone(): void;
}

/**
 * One banner's life: in, a wait, out, gone. A new outcome stops whatever ran before (a fade-out that is stopped
 * never says "gone", so it cannot wipe the outcome that replaced it). With VoiceOver on it stays until it is tapped
 * or replaced: the words are there to be found again after the sheet's closing has been spoken. Its time stands still
 * then, as it does while a sheet or another page lies over it, and goes on with what was left of it.
 */
export class BannerRun {
  private current: Said | null = null;
  private timer: unknown = null;
  private leaving = false;
  /** What is left of its time, as of `since`. */
  private rest = 0;
  private since = 0;
  private covered = false;
  private staying = false;

  constructor(private readonly host: BannerHost) {}

  show(said: Said) {
    this.cancel();
    this.current = said;
    this.leaving = false;
    this.rest = bannerMs(said);
    this.host.fadeIn();
    this.wait();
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

  /** VoiceOver is on: a banner stays until it is tapped or replaced. Off again: its time goes on. */
  stay(staying: boolean) {
    this.staying = staying;
    this.pause();
  }

  /** Something came to lie over the page, or is gone again. */
  cover(covered: boolean) {
    this.covered = covered;
    this.pause();
  }

  /** The outcome was replaced, or the banner went away: nothing that was running may finish. */
  cancel() {
    this.clear();
    this.current = null;
    this.host.stop();
  }

  /** Its time stands still, or goes on, as things are now. */
  private pause() {
    if (!this.covered && !this.staying) return this.wait();
    if (this.timer === null) return;
    this.clear();
    this.rest = Math.max(0, this.rest - (this.host.now() - this.since));
  }

  private wait() {
    if (this.covered || this.staying || this.leaving) return;
    if (this.current === null || this.timer !== null) return;
    this.since = this.host.now();
    this.timer = this.host.setTimer(() => this.hide(), this.rest);
  }

  private clear() {
    if (this.timer !== null) this.host.clearTimer(this.timer);
    this.timer = null;
  }
}
