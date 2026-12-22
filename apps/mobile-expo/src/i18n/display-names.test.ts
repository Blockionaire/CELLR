import { WINE_COUNTRIES, countryName } from "@cellr/domain";
import { afterEach, describe, expect, it } from "vitest";
import { RegionDisplayNames, installRegionNames, namesRegions } from "./display-names";
import { REGION_NAMES } from "./region-names.generated";

/** An `Intl` as Hermes has it: no DisplayNames at all. */
const hermesIntl = () => {
  const intl = Object.create(Intl) as typeof Intl;
  Object.defineProperty(intl, "DisplayNames", {
    value: undefined,
    configurable: true,
    writable: true,
  });
  return intl;
};

const original = Object.getOwnPropertyDescriptor(Intl, "DisplayNames")!;
afterEach(() => {
  Object.defineProperty(Intl, "DisplayNames", original);
});

describe("country names on Hermes", () => {
  it("installs only where the engine cannot name a region itself", () => {
    expect(namesRegions()).toBe(true); // Node names them
    expect(installRegionNames()).toBe(false);
    const hermes = hermesIntl();
    expect(namesRegions(hermes)).toBe(false);
    expect(installRegionNames(hermes)).toBe(true);
    expect(namesRegions(hermes)).toBe(true);
  });

  it("the domain's countryName then says the name in English and Dutch, not the code", () => {
    Object.defineProperty(Intl, "DisplayNames", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(countryName("FR", "nl")).toBe("FR"); // what the app showed before
    expect(installRegionNames()).toBe(true);
    expect(countryName("FR", "nl")).toBe("Frankrijk");
    expect(countryName("FR", "en")).toBe("France");
    expect(countryName("de", "nl-NL")).toBe("Duitsland");
    expect(countryName("ZA", "fr")).toBe("South Africa"); // another language: English
  });

  it("names every country a wine can come from, in both languages, as ICU does", () => {
    const icu = (code: string, language: string) =>
      new (original.value as typeof Intl.DisplayNames)([language], { type: "region" }).of(code);
    for (const code of WINE_COUNTRIES)
      for (const language of ["en", "nl"] as const) {
        const name = new RegionDisplayNames([language], { type: "region" }).of(code);
        expect(name, `${code} in ${language}`).not.toBe(code);
        expect(name).toBe(icu(code, language));
      }
  });

  it("behaves like the engine for what it does not know", () => {
    const names = new RegionDisplayNames("en", { type: "region" });
    expect(names.of("QQ")).toBe("QQ");
    expect(new RegionDisplayNames("en", { type: "region", fallback: "none" }).of("QQ")).toBe(
      undefined,
    );
    expect(() => names.of("France")).toThrow(RangeError);
    expect(() => new RegionDisplayNames("en", { type: "language" })).toThrow(RangeError);
  });

  it("the table holds the same regions in both languages", () => {
    expect(Object.keys(REGION_NAMES.nl).sort()).toEqual(Object.keys(REGION_NAMES.en).sort());
    expect(Object.keys(REGION_NAMES.en).length).toBeGreaterThan(240);
  });
});
