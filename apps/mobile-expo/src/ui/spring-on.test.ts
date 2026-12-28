import { describe, expect, it } from "vitest";
import { springsOn } from "./spring-on";

describe("the heart's spring", () => {
  it("springs only as it turns on, from off, with motion", () => {
    expect(springsOn(false, true, false)).toBe(true);
    expect(springsOn(false, true, true)).toBe(false);
  });

  it("does not spring when the page opens on, turns off, or is no toggle", () => {
    expect(springsOn(true, true, false)).toBe(false);
    expect(springsOn(true, false, false)).toBe(false);
    expect(springsOn(undefined, undefined, false)).toBe(false);
    expect(springsOn(undefined, true, false)).toBe(false);
  });
});
