import { afterEach, describe, expect, it, vi } from "vitest";
import { goOnFrom, nextOpen } from "./go-on";

/**
 * A page as a list of places from top to bottom: enough to say what comes after what. Whether a real browser and a
 * screen reader follow is seen by hand.
 */
class Spot {
  isConnected = true;
  tabIndex = -1;
  parentElement: Spot | null = null;
  focus = vi.fn();
  scrollIntoView = vi.fn();
  constructor(
    readonly at: number,
    readonly drawn = true,
  ) {}
  compareDocumentPosition = (other: Spot) => (other.at > this.at ? 4 : 2);
  getClientRects = () => (this.drawn ? [{}] : []);
  hasAttribute = () => true;
}
const el = (spot: Spot) => spot as unknown as HTMLElement;

const onPage = (open: Spot[], heading: Spot, keyboard = false) => {
  vi.stubGlobal("document", {
    activeElement: { matches: () => keyboard },
    querySelectorAll: () => open,
    querySelector: () => heading,
  });
  vi.stubGlobal("requestAnimationFrame", (then: () => void) => then());
};

describe("after a tap that takes its own button away", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("goes on to the next point that is drawn, never back up", () => {
    const [above, hidden, next] = [new Spot(1), new Spot(6, false), new Spot(8)];
    expect(nextOpen(el(new Spot(5)), [above, hidden, next].map(el))).toBe(next);
    expect(nextOpen(el(new Spot(9)), [above, hidden, next].map(el))).toBeNull();
  });

  it("starts from what is left around the button, else the head of the list, and moves the page for the keyboard only", () => {
    const heading = new Spot(20);
    const gone = new Spot(5);
    const note = new Spot(5);
    note.isConnected = gone.isConnected = false;
    gone.parentElement = note;
    note.parentElement = new Spot(4);
    const next = new Spot(7);
    onPage([new Spot(1), next], heading);
    goOnFrom(el(gone));
    expect(next.focus).toHaveBeenCalledOnce();
    expect(next.scrollIntoView).not.toHaveBeenCalled();
    onPage([new Spot(1)], heading, true);
    goOnFrom(el(gone));
    expect(heading.focus).toHaveBeenCalledOnce();
    expect(heading.scrollIntoView).toHaveBeenCalledOnce();
  });

  it("leaves a button that stays alone", () => {
    const next = new Spot(7);
    onPage([next], new Spot(20));
    goOnFrom(el(new Spot(5)));
    expect(next.focus).not.toHaveBeenCalled();
  });
});
