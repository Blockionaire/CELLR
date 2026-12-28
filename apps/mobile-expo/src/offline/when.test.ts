import { afterEach, describe, expect, it, vi } from "vitest";
import { savedWhen } from "./when";

const AT = new Date(2026, 11, 27, 21, 5).getTime();

describe("from when a saved copy is, in words", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says the day, the month and the time in both languages", () => {
    expect(savedWhen(AT, "nl")).toMatch(/^27 december.*21:05$/);
    expect(savedWhen(AT, "en")).toMatch(/December 27.*09:05/);
  });

  it("still says it where the phone cannot write dates", () => {
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
      throw new RangeError("no such locale");
    });
    expect(savedWhen(AT, "nl")).toBe("2026-12-27 21:05");
  });
});
