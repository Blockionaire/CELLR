import { describe, expect, it } from "vitest";
import { createHeldPress, heldNow } from "./held-press";

describe("a press that waits for the server's answer", () => {
  const open = {};
  const heart = {};

  it("is taken once, by the button that was pressed", () => {
    const held = createHeldPress();
    let told = 0;
    held.subscribe(() => (told += 1));
    held.hold(open, "Open a bottle");
    expect(held.has(open)).toBe(true);
    expect(held.has(heart)).toBe(false);
    expect(held.take(heart, "Favourite")).toBe(false);
    expect(held.take(open, "Open a bottle")).toBe(true);
    expect(held.take(open, "Open a bottle")).toBe(false);
    expect(told).toBe(2);
  });

  it("is the last one only, and gone when dropped", () => {
    const held = createHeldPress();
    held.hold(open, "Open a bottle");
    held.hold(heart, "Favourite");
    expect(held.has(open)).toBe(false);
    held.drop(open); // that button left the page: the other one's press stays
    expect(held.has(heart)).toBe(true);
    held.drop();
    expect(held.take(heart, "Favourite")).toBe(false);
  });

  it("does nothing when the button does something else by now", () => {
    const held = createHeldPress();
    held.hold(open, "Open a bottle"); // and by the answer there is none left: the button adds one
    expect(held.take(open, "Add more bottles")).toBe(false);
    expect(held.has(open)).toBe(false);
  });

  it("waits only while the page says nothing yet, and never goes when nothing can be changed", () => {
    expect(heldNow({ stage: "quiet", readOnly: false, off: false })).toBe("waits");
    expect(heldNow({ stage: "no", readOnly: false, off: false })).toBe("goes");
    expect(heldNow({ stage: "no", readOnly: false, off: true })).toBe("stops");
    for (const stage of ["no", "quiet", "said"] as const)
      expect(heldNow({ stage, readOnly: true, off: false })).toBe("stops");
  });
});
