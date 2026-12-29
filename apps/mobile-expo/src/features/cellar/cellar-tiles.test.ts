import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import { realRouter } from "../../test/real-router";

/**
 * The tiles at the top of the Cellar (cellar-tiles.tsx), read from their source: that file draws with React Native, which
 * does not run under Node.
 */
const source = (name: string) => readFileSync(join(__dirname, name), "utf8");
const tiles = source("cellar-tiles.tsx");
const all = (field: string) =>
  [...tiles.matchAll(new RegExp(`^    ${field}: "([^"]+)"`, "gm"))].map(([, value]) => value!);

const word = (locale: "en" | "nl", key: string) =>
  key
    .split(".")
    .reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], catalog[locale]);

describe("the tiles at the top of the Cellar", () => {
  it("are the wishlist, my taste and Insights, and each opens over the Cellar and comes back to it", () => {
    expect(all("to")).toEqual(["/wishlist", "/taste-profile", "/insights"]);
    for (const to of all("to")) {
      const r = realRouter();
      r.navigate("/cellar");
      const before = r.stack();
      const cellar = r.at();
      r.push(to);
      expect(r.at()).not.toBe(cellar);
      r.back();
      expect(r.at()).toBe(cellar);
      expect(r.stack()).toEqual(before);
    }
  });

  it("have a name and a line for VoiceOver in both languages", () => {
    const keys = [...all("title"), ...all("about")];
    expect(keys).toHaveLength(6);
    for (const key of keys) {
      expect(word("en", key), key).toBeTypeOf("string");
      expect(word("nl", key), key).toBeTypeOf("string");
    }
  });

  it("are also there while the cellar is still empty: a wishlist can come first", () => {
    const screen = source("cellar-screen.tsx");
    expect(screen.split("<CellarTiles />")).toHaveLength(3);
  });
});
