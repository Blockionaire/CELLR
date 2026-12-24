import { describe, expect, it } from "vitest";
import { iconWeight, THIN_FROM } from "./icon-weight";

describe("the weight of a symbol", () => {
  it("is thin from 20 points and light below", () => {
    expect(iconWeight(22, false)).toBe("thin");
    expect(iconWeight(THIN_FROM, false)).toBe("thin");
    expect(iconWeight(16, false)).toBe("light");
  });

  it("is regular with Bold Text on, never fainter than the text", () => {
    expect(iconWeight(22, true)).toBe("regular");
    expect(iconWeight(14, true)).toBe("regular");
  });

  it("is the weight given on purpose, whatever the size", () => {
    expect(iconWeight(16, false, "semibold")).toBe("semibold");
    expect(iconWeight(28, true, "medium")).toBe("medium");
  });
});
