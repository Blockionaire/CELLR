import { describe, expect, it, vi } from "vitest";
import { createOpenOnce } from "./open-once-model";

describe("opening a screen once", () => {
  it("a double tap opens one screen, and the button works again after coming back", () => {
    const go = vi.fn();
    const once = createOpenOnce();
    once.back(); // the screen comes into view
    once.open(go);
    once.open(go);
    expect(go).toHaveBeenCalledTimes(1);
    once.back();
    once.open(go);
    once.open(go);
    expect(go).toHaveBeenCalledTimes(2);
  });
});
