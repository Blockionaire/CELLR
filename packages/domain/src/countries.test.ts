import { afterEach, describe, expect, it, vi } from "vitest";
import { countryName, placeLine } from "./countries";

describe("countryName", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("names a country in the viewer's language", () => {
    expect(countryName("FR", "en")).toBe("France");
    expect(countryName("FR", "nl")).toBe("Frankrijk");
    expect(countryName("DE", "nl")).toBe("Duitsland");
    expect(countryName("ZA", "en")).toBe("South Africa");
  });

  it("has no name without a code", () => {
    expect(countryName(null, "en")).toBeNull();
    expect(countryName("", "nl")).toBeNull();
  });

  it("falls back to the code when it can't be named", () => {
    expect(countryName("F", "en")).toBe("F");
    expect(countryName("FR", "not a locale!")).toBe("FR");
  });

  it("falls back to the code on a runtime without Intl.DisplayNames (such as Hermes)", () => {
    vi.stubGlobal("Intl", { ...Intl, DisplayNames: undefined });
    expect(countryName("FR", "nl")).toBe("FR");
  });
});

describe("placeLine", () => {
  it("puts the region first and the country as context, in both languages", () => {
    expect(placeLine("Bordeaux", "FR", "en")).toBe("Bordeaux, France");
    expect(placeLine("Bordeaux", "FR", "nl")).toBe("Bordeaux, Frankrijk");
  });

  it("leaves out what is missing", () => {
    expect(placeLine(null, "IT", "nl")).toBe("Italië");
    expect(placeLine("Rioja", null, "en")).toBe("Rioja");
    expect(placeLine(null, null, "en")).toBe("");
    expect(placeLine("", "", "en")).toBe("");
  });
});
