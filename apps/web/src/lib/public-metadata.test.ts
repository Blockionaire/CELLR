import { describe, expect, it } from "vitest";
import { publicPageMetadata, publicPageUrl } from "./public-metadata";
import type { PublicSite } from "./public-site";

const SITE: PublicSite = { origin: "https://cellr.example", indexing: true, appStoreUrl: null };
const of = (over: Partial<Parameters<typeof publicPageMetadata>[0]> = {}) =>
  publicPageMetadata({
    page: "/privacy",
    locale: "nl",
    title: "Privacybeleid",
    description: "Wat CELLR bewaart.",
    site: SITE,
    indexable: true,
    ...over,
  });

describe("a public page's metadata", () => {
  it("has one address per language: the plain one for the default, ?lang= for the other", () => {
    expect(publicPageUrl("https://cellr.example", "/", "en")).toBe("https://cellr.example/");
    expect(publicPageUrl("https://cellr.example", "/", "nl")).toBe(
      "https://cellr.example/?lang=nl",
    );
    expect(of().alternates).toEqual({
      canonical: "https://cellr.example/privacy?lang=nl",
      languages: {
        en: "https://cellr.example/privacy",
        nl: "https://cellr.example/privacy?lang=nl",
        "x-default": "https://cellr.example/privacy",
      },
    });
  });

  it("takes every address from the configured one, and names none while that is not set", () => {
    expect(JSON.stringify(of().openGraph)).toContain("https://cellr.example/icons/icon-512.png");
    const without = of({ site: { ...SITE, origin: null } });
    expect(without.alternates).toBeUndefined();
    expect(JSON.stringify(without)).not.toContain("://");
  });

  it("asks not to be indexed unless it may be", () => {
    expect(of().robots).toBeUndefined();
    expect(of({ indexable: false }).robots).toMatchObject({ index: false, follow: false });
  });
});
