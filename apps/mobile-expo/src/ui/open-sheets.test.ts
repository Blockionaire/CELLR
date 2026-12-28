import { describe, expect, it } from "vitest";
import { aSheetIsOpen, sheetOpened } from "./open-sheets";

describe("the open sheets", () => {
  it("are counted until each has closed, once", () => {
    expect(aSheetIsOpen()).toBe(false);
    const first = sheetOpened();
    const second = sheetOpened();
    first();
    first();
    expect(aSheetIsOpen()).toBe(true);
    second();
    expect(aSheetIsOpen()).toBe(false);
  });
});
