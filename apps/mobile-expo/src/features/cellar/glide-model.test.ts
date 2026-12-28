import { describe, expect, it } from "vitest";
import { GLIDE_MS, Glider, glideFrom, leftOf, placeIn, type Spot } from "./glide-model";

const still = { x: 0, y: 0 };
const straight = (t: number) => t;

describe("a card that glides to its new place", () => {
  it("starts where it was seen", () => {
    expect(glideFrom({ x: 0, y: 600 }, { x: 183, y: 0 }, still, 800)).toEqual({ x: -183, y: 600 });
  });

  it("does not move when its place is the same", () => {
    expect(glideFrom({ x: 183, y: 300 }, { x: 183, y: 300.4 }, still, 800)).toBeNull();
  });

  it("comes from the edge of the screen when it was further away than that", () => {
    expect(glideFrom({ x: 0, y: 9000 }, { x: 0, y: 0 }, still, 800)).toEqual({ x: 0, y: 800 });
    expect(glideFrom({ x: 0, y: 0 }, { x: 0, y: 9000 }, still, 800)).toEqual({ x: 0, y: -800 });
  });

  it("goes on from halfway when another change interrupts it", () => {
    const left = leftOf({ x: 100, y: -200 }, GLIDE_MS / 2, straight);
    expect(left).toEqual({ x: 50, y: -100 });
    // its place was (0, 0), it was still seen at (50, −100), and its next place is (0, 300)
    expect(glideFrom(still, { x: 0, y: 300 }, left, 800)).toEqual({ x: 50, y: -400 });
  });

  it("has nothing left once it is over, or when there was none", () => {
    expect(leftOf({ x: 100, y: 0 }, GLIDE_MS, straight)).toEqual(still);
    expect(leftOf(null, 10, straight)).toEqual(still);
  });
});

/** A page as laid out: how tall what is above the wall is, and each card's place on the wall. */
interface Page {
  above: number;
  cards: Record<string, Spot>;
}

describe("a wall that moves with what is above it", () => {
  const ease = (t: number) => 1 - (1 - t) ** 3;
  const REACH = 800;

  /** The wall and its cards as glide.tsx runs them, and where in the page each card is seen at a moment. */
  function screen(first: Page) {
    const wall = new Glider(ease);
    const cards = new Map<string, Glider>();
    const running = new Map<Glider, { from: Spot; since: number }>();
    let page = first;
    const run = (glider: Glider, now: Spot, ms: number) => {
      const from = glider.to(now, ms, REACH);
      if (from) running.set(glider, { from, since: ms });
    };
    const show = (next: Page, ms: number) => {
      const order = Object.keys(next.cards).join("|") !== Object.keys(page.cards).join("|");
      page = next;
      for (const [id, spot] of Object.entries(next.cards)) {
        const card = cards.get(id) ?? new Glider(ease);
        // a card looks only when the wines change (its `arrangement`), the wall every time
        if (!cards.has(id) || order) run(card, spot, ms);
        cards.set(id, card);
      }
      run(wall, { x: 0, y: next.above }, ms);
    };
    const off = (glider: Glider | undefined, ms: number) => {
      const going = glider && running.get(glider);
      return leftOf(going?.from ?? null, going ? ms - going.since : 0, ease);
    };
    show(first, 0);
    return {
      show,
      seen(id: string, ms: number): Spot {
        const place = page.cards[id]!;
        const [a, b] = [off(cards.get(id), ms), off(wall, ms)];
        return { x: place.x + a.x + b.x, y: page.above + place.y + a.y + b.y };
      },
    };
  }

  const two: Page = { above: 200, cards: { a: { x: 0, y: 0 }, b: { x: 180, y: 0 } } };

  it("keeps each card where it was seen when the chips take another line and the cards change places at once", () => {
    const on = screen(two);
    on.show({ above: 244, cards: { b: { x: 0, y: 0 }, a: { x: 180, y: 0 } } }, 1000);
    expect(on.seen("a", 1000)).toEqual({ x: 0, y: 200 });
    expect(on.seen("b", 1000)).toEqual({ x: 180, y: 200 });
    expect(on.seen("a", 1000 + GLIDE_MS)).toEqual({ x: 180, y: 244 });
  });

  it("does so when only the chips or the count change, and not one card", () => {
    const on = screen(two);
    on.show({ ...two, above: 160 }, 1000);
    expect(on.seen("a", 1000)).toEqual({ x: 0, y: 200 });
    expect(on.seen("a", 1000 + GLIDE_MS)).toEqual({ x: 0, y: 160 });
  });

  it("does not jump when a second change comes halfway", () => {
    const on = screen(two);
    on.show({ above: 244, cards: { b: { x: 0, y: 0 }, a: { x: 180, y: 0 } } }, 1000);
    const halfway = on.seen("a", 1100);
    on.show({ above: 200, cards: { a: { x: 0, y: 0 }, b: { x: 180, y: 0 } } }, 1100);
    const after = on.seen("a", 1100);
    expect(after.x).toBeCloseTo(halfway.x);
    expect(after.y).toBeCloseTo(halfway.y);
  });

  it("goes on as it was when the page is drawn again and nothing moved", () => {
    const wall = new Glider(ease);
    wall.settle({ x: 0, y: 200 });
    expect(wall.to({ x: 0, y: 244 }, 0, REACH)).toEqual({ x: 0, y: -44 });
    expect(wall.to({ x: 0, y: 244 }, 100, REACH)).toBeNull();
    // still counted from the first moment: at 100 ms this much of it is left
    const left = leftOf({ x: 0, y: -44 }, 100, ease).y;
    expect(wall.to({ x: 0, y: 200 }, 100, REACH)?.y).toBeCloseTo(44 + left);
  });

  it("takes a new place without a glide after a turned phone or another text size", () => {
    const wall = new Glider(ease);
    wall.settle({ x: 0, y: 200 });
    wall.settle({ x: 0, y: 500 });
    expect(wall.to({ x: 0, y: 500 }, 0, REACH)).toBeNull();
  });

  it("knows its place in the page however far that is scrolled", () => {
    const rect = (x: number, y: number) => ({ getBoundingClientRect: () => ({ x, y }) });
    expect(placeIn(rect(0, 60), rect(0, 290))).toEqual({ x: 0, y: 230 });
    expect(placeIn(rect(0, -840), rect(0, -610))).toEqual({ x: 0, y: 230 });
  });
});
