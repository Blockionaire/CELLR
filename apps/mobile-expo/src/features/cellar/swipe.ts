/**
 * Swiping a row to star it (swipe-favorite.tsx): how far the row follows, when letting go counts and what it then
 * sends. Pure, so a whole gesture is tested without a phone; what is drawn is behind `SwipeView`.
 */

/** How far the finger goes before letting go stars the wine: the web's 88, counted from where it came down. */
export const SWIPE_AT = 88;
/** The finger must first go this far to the right, and hardly up or down, before a touch is a swipe and not a scroll. */
export const SWIPE_START = 14;
export const SWIPE_SLANT = 10;
/** How far the row has come when letting go counts: it sets off once the touch is a swipe. */
export const ROW_AT = SWIPE_AT - SWIPE_START;
/** Past that the row holds back: it follows a third of the way. */
const GIVE = 0.33;

/** Where the row is for a finger `travel` to the right of where it came down; never to the left. */
export function rowAt(travel: number): number {
  const went = Math.max(0, travel - SWIPE_START);
  return went <= ROW_AT ? went : ROW_AT + (went - ROW_AT) * GIVE;
}

/** Whether letting go here stars (or un-stars) the wine. */
export const isArmed = (travel: number): boolean => travel >= SWIPE_AT;

/** What a swipe does to the row on screen. */
export interface SwipeView {
  /** A touch became a swipe: letting go far enough stars the wine (`on`) or takes its star away. */
  take(on: boolean): void;
  /** The row is `x` to the right of its place. */
  move(x: number): void;
  /** Letting go now counts, or no longer does. */
  arm(armed: boolean): void;
  /** The same under Reduce Motion: said without anything moving or growing. */
  mark(armed: boolean): void;
  /** The finger is gone: the row springs home. */
  home(): void;
  /** The same under Reduce Motion: everything is at its place at once. */
  still(): void;
  /** No finger at all: the row opens as far as letting go would count, waits a moment and springs home. */
  peek(): void;
}

/** The row as it is now: it may change while the finger is on it (the cellar is read again, the phone goes offline). */
export interface SwipeNow {
  favorite: boolean;
  /** Sends the new value; null when there is no way to change it now. */
  onSwipe: ((on: boolean) => void) | null;
  reduced: boolean;
}

/**
 * One row under a finger. What it will send is settled when the touch becomes a swipe, as that is what the row shows;
 * where the finger is let go decides whether it is sent. If the wine is so already by then, or may not be changed any
 * more, nothing is. Never the opposite of what was shown.
 *
 * The gesture counts its `translationX` from where it became a swipe, not from where the finger came down (gesture
 * handler sets it to zero there), so what came before is added.
 */
export class Swipe {
  private readonly view: SwipeView;
  private now: SwipeNow;
  private down: number | null = null;
  private before = SWIPE_START;
  /** What letting go sends; null while no swipe is going on. */
  private wanted: boolean | null = null;
  private armed = false;

  constructor(view: SwipeView, now: SwipeNow) {
    this.view = view;
    this.now = now;
  }

  readonly update = (now: SwipeNow) => {
    this.now = now;
  };

  /**
   * Whether the row could show by itself now that it can be swiped: no finger is on it, a swipe would do something (no
   * heart is being sent, the phone is online), and not under Reduce Motion. Asked before the one hint is used up.
   */
  canPeek(): boolean {
    return this.down === null && this.now.onSwipe !== null && !this.now.reduced;
  }

  /** The row shows by itself that it can be swiped (swipe-hint.ts). Nothing is sent. */
  peek() {
    if (!this.canPeek()) return;
    this.view.take(!this.now.favorite);
    this.view.peek();
  }

  begin(event: { absoluteX: number }) {
    this.down = event.absoluteX;
  }

  activate(event: { absoluteX: number }) {
    this.before = Math.max(SWIPE_START, this.down === null ? 0 : event.absoluteX - this.down);
    this.wanted = !this.now.favorite;
    this.armed = false;
    this.view.take(this.wanted);
  }

  move(event: { translationX: number }) {
    if (this.wanted === null) return;
    const travel = this.before + event.translationX;
    if (!this.now.reduced) this.view.move(rowAt(travel));
    const armed = isArmed(travel);
    if (armed === this.armed) return;
    this.armed = armed;
    if (this.now.reduced) this.view.mark(armed);
    else this.view.arm(armed);
  }

  /** The finger is off the row, whatever came of its touch: a swipe, a scroll or a tap. */
  lift() {
    this.down = null;
  }

  /** `canceled`: the phone or the list took the touch away, or swiping was switched off under it. */
  end(event: { translationX: number; canceled: boolean }) {
    const { wanted } = this;
    if (wanted === null) return;
    // where it is let go counts, not where it was last seen: the two can be a frame apart
    if (!event.canceled) this.move(event);
    const meant = !event.canceled && this.armed;
    this.wanted = null;
    this.armed = false;
    const { favorite, onSwipe, reduced } = this.now;
    if (reduced) this.view.still();
    else this.view.home();
    if (meant && favorite !== wanted) onSwipe?.(wanted);
  }
}
