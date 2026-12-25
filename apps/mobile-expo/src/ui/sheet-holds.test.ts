import { describe, expect, it } from "vitest";
import { SheetHolds } from "./sheet-holds";

describe("who holds a sheet still", () => {
  it("is held while anyone holds it, and free once all have let go", () => {
    const holds = new SheetHolds();
    expect(holds.set("drag", true)).toBe(true);
    expect(holds.set("drag", false)).toBe(false);
  });

  it("one letting go leaves the sheet held by the other (the chart's drag and lift)", () => {
    const holds = new SheetHolds();
    holds.set("lift", true);
    // the drag lost to the lift: its end clears only its own hold, which it never set
    expect(holds.set("drag", false)).toBe(true);
    holds.set("drag", true);
    expect(holds.set("lift", false)).toBe(true);
    expect(holds.set("drag", false)).toBe(false);
  });

  it("letting go twice, or without holding, changes nothing", () => {
    const holds = new SheetHolds();
    expect(holds.set("stars", false)).toBe(false);
    holds.set("stars", true);
    expect(holds.set("stars", false)).toBe(false);
    expect(holds.set("stars", false)).toBe(false);
  });
});
