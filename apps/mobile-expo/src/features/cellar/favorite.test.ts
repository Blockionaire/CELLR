import { describe, expect, it } from "vitest";
import { heartOf, heartTaps } from "./favorite";

const wine = { wineId: "w1", favorite: false };
const other = { wineId: "w2", favorite: true };

describe("a heart in the cellar", () => {
  it("shows the wish at once while its write is on its way, on that wine only", () => {
    const wish = { wineId: "w1", on: true };
    expect(heartOf(wine, wish, "pending")).toEqual({ on: true, busy: true });
    expect(heartOf(other, wish, "pending")).toEqual({ on: true, busy: false });
  });

  it("shows the cellar's own value once the write is done (read again before it answered)", () => {
    expect(heartOf({ ...wine, favorite: true }, { wineId: "w1", on: true }, "done")).toEqual({
      on: true,
      busy: false,
    });
  });

  it("goes back to what it was after a failure, or a write a sign-out dropped", () => {
    const wish = { wineId: "w1", on: true };
    expect(heartOf(wine, wish, "failed")).toEqual({ on: false, busy: false });
    expect(heartOf(wine, wish, "idle")).toEqual({ on: false, busy: false });
    expect(heartOf(wine, null, "idle")).toEqual({ on: false, busy: false });
  });

  it("sends nothing offline, nor while another heart's write is on its way", () => {
    expect(heartTaps(false, "idle")).toBe(true);
    expect(heartTaps(false, "failed")).toBe(true);
    expect(heartTaps(false, "done")).toBe(true);
    expect(heartTaps(false, "pending")).toBe(false);
    expect(heartTaps(true, "idle")).toBe(false);
  });
});
