import { describe, expect, it } from "vitest";
import { AI_CONSENT_PURPOSES, AI_CONSENT_VERSIONS } from "@cellr/domain";
import en from "../../messages/en.json";
import nl from "../../messages/nl.json";
import { pickLocale } from "./config";

/** Every key path, with the placeholders each message uses ({name}, plural arguments…). */
function flatten(value: unknown, path = ""): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (typeof value === "string") {
    // Plural branches ("one {…}", "=0 {…}") are text, not placeholders: blank their opening brace first.
    const text = value.replace(
      /(?<=(?:plural,|\})\s*)(?:(?:zero|one|two|few|many|other)|=\d+)\s*\{/g,
      "(",
    );
    const args = [...text.matchAll(/\{(\w+)(?:,|\})/g)].map((m) => m[1]!);
    out.set(path, [...new Set(args)].sort());
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value))
      for (const [p, a] of flatten(v, path ? `${path}.${k}` : k)) out.set(p, a);
  }
  return out;
}

describe("translations", () => {
  const english = flatten(en);
  const dutch = flatten(nl);

  it("Dutch has exactly the keys English has", () => {
    expect([...dutch.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it("every message uses the same placeholders in both languages", () => {
    for (const [key, args] of english) expect({ key, args: dutch.get(key) }).toEqual({ key, args });
  });

  it("Dutch says it in Dutch: no English words that slipped through", () => {
    const values = (v: unknown): string[] =>
      typeof v === "string"
        ? [v]
        : v && typeof v === "object"
          ? Object.values(v).flatMap(values)
          : [];
    const text = values(nl).join("\n");
    for (const word of ["Wishlist", "wishlist", "Cellar", "Bottles", "Rating", "Tasting"])
      expect(text, word).not.toMatch(new RegExp(`\\b${word}\\b`));
  });

  it("the Sommelier's stock lines format every number for the language (2,5 in Dutch, 2.5 in English)", () => {
    // A plain {free} prints the raw number, "2.5", even in Dutch. Only words, and the number of people the person
    // typed (echoed as typed), may stay plain; every counted number goes through `{…, number}`.
    const words = new Set(["wine", "sizes", "gathering", "assumption", "names", "people"]);
    for (const [lang, messages] of [
      ["en", en],
      ["nl", nl],
    ] as const)
      for (const [key] of flatten(messages.sommelier.stock, "sommelier.stock")) {
        const text = key
          .split(".")
          .reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], messages) as string;
        const plain = [...text.matchAll(/\{(\w+)\}/g)]
          .map((m) => m[1]!)
          .filter((a) => !words.has(a));
        expect({ lang, key, plain }).toEqual({ lang, key, plain: [] });
      }
  });

  it("nothing is left empty", () => {
    for (const [key] of dutch) expect(key).toBeTruthy();
    expect(JSON.stringify(nl)).not.toContain('""');
  });
});

describe("the AI consent texts", () => {
  // The version a person agrees to is the one of the text shown (`aiConsent.<purpose>.version`); the server accepts
  // only the current one. A version changed on one side only fails here. (A text changed without a new version is
  // not caught: change the text, its version here and AI_CONSENT_VERSIONS together.)
  it("say the version the server requires, in both languages", () => {
    for (const purpose of AI_CONSENT_PURPOSES)
      for (const catalogue of [en, nl])
        expect(catalogue.aiConsent[purpose].version).toBe(AI_CONSENT_VERSIONS[purpose]);
  });
});

describe("pickLocale", () => {
  it("takes the first language we have", () => {
    expect(pickLocale("nl-NL,nl;q=0.9,en;q=0.8")).toBe("nl");
    expect(pickLocale("fr-FR,fr;q=0.9,en;q=0.8")).toBe("en");
    expect(pickLocale("de,nl;q=0.5")).toBe("nl");
    expect(pickLocale(null)).toBe("en");
    expect(pickLocale("")).toBe("en");
  });
});
