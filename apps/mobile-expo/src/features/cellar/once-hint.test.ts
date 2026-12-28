import { describe, expect, it } from "vitest";
import { fakeHintMarker } from "../../test/fakes";
import { createHint } from "./once-hint";

describe("a hint that is given once", () => {
  it("is given once, also after the app was closed, and written before anything moves", async () => {
    const marker = fakeHintMarker();
    const hint = createHint(marker);
    const both = [hint.take(), hint.take()];
    expect(await Promise.all(both)).toEqual([true, false]);
    expect(marker.there).toBe(true);
    expect(await createHint(marker).take()).toBe(false);
  });

  it("is given again to the next person on this phone", async () => {
    const marker = fakeHintMarker();
    const hint = createHint(marker);
    await hint.take();
    await hint.clear();
    expect(marker.there).toBe(false);
    expect(await hint.take()).toBe(true);
  });

  it("is not given when it cannot be remembered or looked up", async () => {
    const full = { ...fakeHintMarker(), write: () => Promise.reject(new Error("disk full")) };
    expect(await createHint(full).take()).toBe(false);
    const unread = { ...fakeHintMarker(), exists: () => Promise.reject(new Error("no")) };
    expect(await createHint(unread).take()).toBe(false);
  });
});
