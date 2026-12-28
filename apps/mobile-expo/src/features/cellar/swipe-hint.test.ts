import { describe, expect, it } from "vitest";
import { fakeHintMarker } from "../../test/fakes";
import { createSwipeHint, hintFor, inSight } from "./swipe-hint";

describe("the swipe hint", () => {
  it("is given once, also after the app was closed, and written before the row moves", async () => {
    const marker = fakeHintMarker();
    const hint = createSwipeHint(marker);
    const both = [hint.take(), hint.take()];
    expect(await Promise.all(both)).toEqual([true, false]);
    expect(marker.there).toBe(true);
    expect(await createSwipeHint(marker).take()).toBe(false);
  });

  it("is given again to the next person on this phone", async () => {
    const marker = fakeHintMarker();
    const hint = createSwipeHint(marker);
    await hint.take();
    await hint.clear();
    expect(marker.there).toBe(false);
    expect(await hint.take()).toBe(true);
  });

  it("is not given when it cannot be remembered or looked up", async () => {
    const full = { ...fakeHintMarker(), write: () => Promise.reject(new Error("disk full")) };
    expect(await createSwipeHint(full).take()).toBe(false);
    const unread = { ...fakeHintMarker(), exists: () => Promise.reject(new Error("no")) };
    expect(await createSwipeHint(unread).take()).toBe(false);
  });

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
