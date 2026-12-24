import { describe, expect, it } from "vitest";
import { GLIDE_MS, glideFrom, leftOf } from "./glide-model";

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
