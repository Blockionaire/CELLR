import { describe, expect, it } from "vitest";
import { isScreen, SCREENS, variantOf, VARIANTS, type Screen } from "./variants";

const screens = Object.keys(VARIANTS) as Screen[];

describe("the variants of the screen prototypes", () => {
  it("every screen in the navigation has variants, and the first one is the Phase 1d recommendation", () => {
    expect(SCREENS.map((s) => s.key).sort()).toEqual([...screens].sort());
    for (const screen of screens) {
      expect(VARIANTS[screen].length, screen).toBeGreaterThan(0);
      expect(VARIANTS[screen][0]!.phase, screen).toBe("1d");
    }
  });

  it("the keys of a screen's variants are unique", () => {
    for (const screen of screens) {
      const keys = VARIANTS[screen].map((v) => v.key);
      expect(new Set(keys).size, screen).toBe(keys.length);
    }
  });

  it("an unknown or missing variant falls back to the recommendation, never to nothing", () => {
    expect(variantOf("home", undefined).key).toBe(VARIANTS.home[0]!.key);
    expect(variantOf("home", "nope").key).toBe(VARIANTS.home[0]!.key);
    expect(variantOf("home", "1c").phase).toBe("1c");
  });

  it("only known screens are screens", () => {
    expect(isScreen("racks")).toBe(true);
    expect(isScreen("admin")).toBe(false);
    expect(isScreen("__proto__")).toBe(false);
  });

  it("every Phase 1d variant says what it keeps, what to try, and whether it beats the existing screen", () => {
    for (const screen of screens)
      for (const variant of VARIANTS[screen].filter((v) => v.phase === "1d")) {
        const id = `${screen}/${variant.key}`;
        expect(variant.notes.verdict?.length ?? 0, id).toBeGreaterThan(0);
        expect(variant.notes.kept?.length ?? 0, id).toBeGreaterThan(0);
        expect(variant.notes.proposal.length, id).toBeGreaterThan(0);
        expect(variant.notes.tryThis.length, id).toBeGreaterThan(0);
      }
  });
});
