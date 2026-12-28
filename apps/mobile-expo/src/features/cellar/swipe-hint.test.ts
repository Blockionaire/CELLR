import { describe, expect, it } from "vitest";
import { hintFor, inSight } from "./swipe-hint";

describe("the swipe hint", () => {
  it("moves a row, says a sentence under Reduce Motion, and does neither with VoiceOver", () => {
    const page = { list: true, stars: true, reduced: false, screenReader: false };
    expect(hintFor(page)).toBe("row");
    expect(hintFor({ ...page, reduced: true })).toBe("words");
    expect(hintFor({ ...page, screenReader: true })).toBeNull();
    expect(hintFor({ ...page, screenReader: true, reduced: true })).toBeNull();
    expect(hintFor({ ...page, list: false })).toBeNull();
    expect(hintFor({ ...page, stars: false })).toBeNull();
  });

  it("waits for a row that is on the screen whole", () => {
    expect(inSight(430, 121, 852)).toBe(true);
    expect(inSight(40, 121, 852)).toBe(false); // under the search bar
    expect(inSight(700, 121, 852)).toBe(false); // under the tabs
  });
});
