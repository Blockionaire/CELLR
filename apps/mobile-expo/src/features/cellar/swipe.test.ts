import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isArmed, ROW_AT, rowAt, Swipe, SWIPE_AT, SWIPE_START, type SwipeNow } from "./swipe";

describe("a row that is swiped", () => {
  it("sets off once the touch is a swipe, and never to the left", () => {
    expect(rowAt(SWIPE_START)).toBe(0);
    expect(rowAt(SWIPE_START + 1)).toBe(1);
    expect(rowAt(-40)).toBe(0);
  });

  it("counts from 88 points under the finger, the web's, and from there the row holds back", () => {
    expect(SWIPE_AT).toBe(88);
    expect(isArmed(87)).toBe(false);
    expect(isArmed(88)).toBe(true);
    expect(rowAt(88)).toBe(ROW_AT);
    expect(rowAt(188)).toBeCloseTo(ROW_AT + 33);
  });
});

/**
 * A row with a finger on it. The finger's events are the gesture handler's own: where it came down, then nothing until
 * it went 14 points to the right, and from there a translation that starts at zero again.
 */
function row(start: Partial<SwipeNow> = {}) {
  const sent: boolean[] = [];
  const seen: string[] = [];
  const x: number[] = [];
  const onSwipe = (on: boolean) => void sent.push(on);
  let now: SwipeNow = { favorite: false, onSwipe, reduced: false, ...start };
  const swipe = new Swipe(
    {
      take: (on) => seen.push(on ? "stars" : "unstars"),
      move: (to) => x.push(to),
      arm: (armed) => seen.push(armed ? "armed" : "not armed"),
      mark: (armed) => seen.push(armed ? "marked" : "not marked"),
      home: () => seen.push("home"),
      still: () => seen.push("still"),
      peek: () => seen.push("peek"),
    },
    now,
  );
  const DOWN = 50;
  let from: number | null = null;
  const at = (travel: number) => ({ translationX: travel - (from ?? 0) });
  return {
    sent,
    seen,
    x,
    peek: () => swipe.peek(),
    canPeek: () => swipe.canPeek(),
    lift: () => swipe.lift(),
    change(next: Partial<SwipeNow>) {
      now = { ...now, ...next };
      swipe.update(now);
    },
    down() {
      from = null;
      swipe.begin({ absoluteX: DOWN });
    },
    to(travel: number) {
      if (from !== null) return swipe.move(at(travel));
      if (travel < SWIPE_START) return;
      from = travel;
      swipe.activate({ absoluteX: DOWN + travel });
    },
    up(travel: number) {
      if (from !== null) swipe.end({ ...at(travel), canceled: false });
    },
    lost(travel: number) {
      if (from !== null) swipe.end({ ...at(travel), canceled: true });
    },
  };
}

/** From where it came down to `travel`, in steps of a few points. */
function drag(on: ReturnType<typeof row>, travel: number) {
  on.down();
  for (let went = 0; went < travel; went += 7) on.to(went);
  on.to(travel);
}

describe("what a swipe sends", () => {
  it("the new value, once, at 88 points of finger; nothing a point short", () => {
    const short = row();
    drag(short, 87);
    short.up(87);
    expect(short.sent).toEqual([]);
    const far = row();
    drag(far, 88);
    far.up(88);
    expect(far.sent).toEqual([true]);
    expect(far.seen).toEqual(["stars", "armed", "home"]);
    const starred = row({ favorite: true });
    drag(starred, 120);
    starred.up(120);
    expect(starred.sent).toEqual([false]);
  });

  it("counts the finger's own way, however late a fast one became a swipe", () => {
    const fast = row();
    fast.down();
    fast.to(47); // the first the handler saw of it
    fast.to(80);
    fast.up(88);
    expect(fast.sent).toEqual([true]);
  });

  it("goes by where it is let go, not by where it was last seen", () => {
    const back = row();
    drag(back, 120);
    back.up(60);
    expect(back.sent).toEqual([]);
    const further = row();
    drag(further, 70);
    further.up(95);
    expect(further.sent).toEqual([true]);
  });

  it("nothing when the touch was taken away, however far it was, and the row still goes home", () => {
    const on = row();
    drag(on, 140);
    on.lost(140);
    expect(on.sent).toEqual([]);
    expect(on.seen.at(-1)).toBe("home");
  });

  it("nothing for a touch that never became a swipe", () => {
    const on = row();
    drag(on, 13);
    on.up(13);
    expect(on.seen).toEqual([]);
    expect(on.sent).toEqual([]);
  });
});

describe("a row that changes under the finger", () => {
  it("never sends the opposite of what it shows: the wine was starred elsewhere meanwhile", () => {
    const on = row({ favorite: false });
    drag(on, 100);
    on.change({ favorite: true });
    on.up(100);
    expect(on.seen[0]).toBe("stars");
    expect(on.sent).toEqual([]);
  });

  it("still sends what it shows when the star came and went", () => {
    const on = row({ favorite: false });
    drag(on, 100);
    on.change({ favorite: true });
    on.change({ favorite: false });
    on.up(100);
    expect(on.sent).toEqual([true]);
  });

  it("sends through the newest way to change it, and not at all when there is none any more", () => {
    const newest: boolean[] = [];
    const on = row();
    drag(on, 100);
    on.change({ onSwipe: (value) => void newest.push(value) });
    on.up(100);
    expect([on.sent, newest]).toEqual([[], [true]]);
    const offline = row();
    drag(offline, 100);
    offline.change({ onSwipe: null });
    offline.up(100);
    expect(offline.sent).toEqual([]);
    expect(offline.seen.at(-1)).toBe("home");
  });

  it("two swipes in a row send one value each, and the second its own", () => {
    const on = row();
    drag(on, 100);
    on.up(100);
    on.change({ favorite: true });
    drag(on, 30);
    on.up(30); // too short: the first swipe's distance is not still there
    drag(on, 100);
    on.up(100);
    expect(on.sent).toEqual([true, false]);
  });

  it("a swipe while the first is on its way sends nothing", () => {
    const on = row();
    drag(on, 100);
    on.up(100);
    on.change({ favorite: true, onSwipe: null });
    drag(on, 100);
    on.up(100);
    expect(on.sent).toEqual([true]);
  });
});

describe("a swipe under Reduce Motion", () => {
  it("moves and grows nothing, says when letting go counts, and sends the same", () => {
    const on = row({ reduced: true });
    drag(on, 100);
    on.to(80);
    on.to(130);
    on.up(130);
    expect(on.x).toEqual([]);
    expect(on.seen).toEqual(["stars", "marked", "not marked", "marked", "still"]);
    expect(on.sent).toEqual([true]);
  });
});

/** The hint of swipe-hint.ts: the row shows itself, and nothing is sent. */
describe("a row that opens by itself", () => {
  it("shows the heart a swipe would give, and sends nothing", () => {
    const on = row();
    on.peek();
    expect(on.seen).toEqual(["stars", "peek"]);
    expect(on.sent).toEqual([]);
    const starred = row({ favorite: true });
    starred.peek();
    expect(starred.seen).toEqual(["unstars", "peek"]);
  });

  it("does not under a finger, not where a swipe does nothing, and not under Reduce Motion", () => {
    const held = row();
    drag(held, 40);
    held.peek();
    expect(held.seen).toEqual(["stars"]);
    for (const now of [{ onSwipe: null }, { reduced: true }]) {
      const still = row(now);
      still.peek();
      expect(still.seen).toEqual([]);
    }
  });

  it("says beforehand whether it can, so that the one hint is not used up on a row that stays shut", () => {
    const on = row();
    expect(on.canPeek()).toBe(true);
    on.down(); // a finger that only rests on it, or scrolls
    expect(on.canPeek()).toBe(false);
    on.lift();
    expect(on.canPeek()).toBe(true);
    drag(on, 100);
    on.up(100);
    on.lift();
    expect(on.canPeek()).toBe(true);
    on.change({ onSwipe: null }); // its heart is being sent
    expect(on.canPeek()).toBe(false);
    expect(row({ reduced: true }).canPeek()).toBe(false);
  });

  it("gives way to a finger, and can still be swiped", () => {
    const on = row();
    on.peek();
    drag(on, 100);
    on.up(100);
    expect(on.sent).toEqual([true]);
  });
});

/** The gesture and the page around it, read from the source: neither can run under Node. */
describe("the cellar's list on screen", () => {
  const read = (...path: string[]) => readFileSync(join(__dirname, ...path), "utf8");
  const swipe = read("swipe-favorite.tsx");
  const screen = read("cellar-screen.tsx");
  const glide = read("glide.tsx");
  const bar = read("search-bar.tsx");

  it("a swipe is one finger, clearly to the right; a scroll stays a scroll", () => {
    expect(swipe).toContain("maxPointers: 1,");
    expect(swipe).toContain("activeOffsetX: SWIPE_START,");
    expect(swipe).toContain("failOffsetX: -SWIPE_SLANT,");
    expect(swipe).toContain("failOffsetY: [-SWIPE_SLANT, SWIPE_SLANT],");
  });

  it("a swipe a phone took away stars nothing, and nothing is swiped without a way to star", () => {
    expect(swipe).toContain("onDeactivate: (event) => swipe.end(event),");
    expect(swipe).toContain("onFinalize: () => swipe.lift(),");
    expect(swipe).toContain("if (aSheetIsOpen() || !swipe.canPeek()) return;");
    expect(swipe).toContain("const enabled = onSwipe !== null;");
    expect(swipe).toMatch(/runOnJS: true,\s+enabled,/);
    expect(swipe).toContain("accessibilityElementsHidden");
  });

  it("a finger stops a row that opens by itself, so that it does not spring home from under it", () => {
    expect(swipe).toMatch(/this\.take = \(on\) => \{[\s\S]{0,120}this\.opening\?\.stop\(\);/);
    expect(swipe).toMatch(
      /opening\.start\(\(\{ finished \}\) => \{\s+if \(finished\) this\.home\(\);/,
    );
    // someone who swiped by themselves is shown nothing any more
    expect(screen).toContain("void takeHint();");
  });

  it("typing sends no row's gesture to the native side again: its config stays the same object", () => {
    expect(swipe).toContain("[enabled, swipe],");
    expect(swipe).toContain("usePanGesture(gesture)");
  });

  it("the bar is the part that sticks: the first after the page's title", () => {
    expect(screen).toContain("stickyHeaderIndices={STICKS}");
    expect(screen).toContain("const STICKS = [1];");
    expect(screen).toContain("ListHeaderComponent={");
    // a list that takes views off the screen by where they were laid out would take the stuck bar too
    expect(screen).not.toContain("removeClippedSubviews");
  });

  it("the glass comes from where the bar sticks, moved there and never faded: a blur may not draw then", () => {
    expect(bar).toMatch(
      /translateX: scrolled\.interpolate\(\{\s*inputRange: \[rest, rest \+ 1\],[\s\S]{0,250}<GlassFill/,
    );
    expect(bar).toMatch(/opacity: scrolled[\s\S]{0,250}\/>\s*<\/>/);
  });

  it("the wines are searched when the search they follow changes, not at every key; the page stays tall till then", () => {
    expect(screen).toContain("[all, index, query, filters, sort],");
    expect(screen).toContain("const held = narrowed || isNarrowed(choice);");
  });

  it("a glide moves transforms only, from a place read before the frame is painted", () => {
    expect(glide).toContain("useLayoutEffect(() => {");
    expect(glide).toContain("view.current.offsetTop");
    expect(glide).toContain("if (reduced) card.jump(now);");
    expect(glide).toContain("if (reduced || framed.current !== frame) wall.jump(now);");
    for (const source of [glide, swipe, screen, bar])
      expect(source).not.toContain("useNativeDriver: false");
  });
});
