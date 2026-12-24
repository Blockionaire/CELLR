import { describe, expect, it } from "vitest";
import { catalog } from "./catalog";
import { bandNumber, scoreNumber, starsNumber } from "./stars";

const translator =
  (locale: "en" | "nl") =>
  (key: string): string =>
    key
      .split(".")
      .reduce<unknown>(
        (at, part) => (at as Record<string, unknown>)[part],
        catalog[locale],
      ) as string;

describe("a number of stars, the one way the app writes it", () => {
  it("always has one decimal, in the language's own sign", () => {
    expect(starsNumber(translator("en"), 4)).toBe("4.0");
    expect(starsNumber(translator("en"), 4.2)).toBe("4.2");
    expect(starsNumber(translator("nl"), 4.2)).toBe("4,2");
    expect(starsNumber(translator("nl"), 5)).toBe("5,0");
    expect(scoreNumber(translator("nl"), 8.4)).toBe("4,2");
    expect(scoreNumber(translator("en"), 7)).toBe("3.5");
  });

  it("writes a half-star band the same way", () => {
    expect(bandNumber(translator("en"), 7)).toBe("4.0–4.4");
    expect(bandNumber(translator("nl"), 8)).toBe("4,5–4,9");
    expect(bandNumber(translator("nl"), 9)).toBe("5,0");
    expect(bandNumber(translator("en"), 0)).toBe("0.5–0.9");
  });

  it("rounds an average to a tenth", () => {
    expect(starsNumber(translator("en"), 4.26)).toBe("4.3");
    expect(starsNumber(translator("nl"), 3.04)).toBe("3,0");
  });
});
