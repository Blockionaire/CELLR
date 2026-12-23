import { SHARE_ITEMS, type FriendTaste } from "@cellr/domain";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import { LOCALES, type Locale } from "../../i18n/locale";
import type { Translate } from "../places/copy";
import {
  entryLine,
  listWords,
  nameOf,
  oneDecimal,
  shareWords,
  sinceLine,
  tasteSentence,
  underName,
} from "./copy";

/** The real catalogue, failing on any missing or broken message, as the phone would show it. */
function translator(locale: Locale): Translate {
  const t = createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  });
  return t as unknown as Translate;
}
const en = translator("en");
const nl = translator("nl");

const ann = { userId: "1", handle: "ann", displayName: "Ann", friendCode: null };
const taste: FriendTaste = {
  tastings: 9,
  average: 4.2,
  byType: [{ type: "red", count: 9, average: 4.2 }],
  regions: [],
  words: [],
  structure: { body: 4, tannin: 4, sweetness: 1, acidity: 3 },
  favourites: [],
};

describe("how a person is named", () => {
  it("by their name, with the account name under it only when that adds something", () => {
    expect(underName(en, ann, "waiting")).toBe("@ann · waiting");
    expect(underName(en, { ...ann, displayName: null }, "waiting")).toBe("waiting");
    expect(nameOf(nl, { ...ann, displayName: null, handle: null })).toBe("Iemand");
  });

  it("with since when, short in a list and in full on their page", () => {
    const iso = "2026-12-10T12:00:00Z";
    expect(sinceLine(en, iso, "en")).toBe("friends since Dec 2026");
    expect(sinceLine(en, iso, "en", "long")).toBe("friends since December 2026");
    expect(sinceLine(nl, iso, "nl", "long")).toContain("december 2026");
  });
});

describe("a taste in a sentence", () => {
  it("joins words as the web's Intl.ListFormat does", () => {
    const words = ["full", "firm", "dry"];
    const list = new Intl.ListFormat("en", { type: "conjunction" });
    for (const n of [1, 2, 3])
      expect(listWords(en, words.slice(0, n))).toBe(list.format(words.slice(0, n)));
    const dutch = new Intl.ListFormat("nl", { type: "conjunction" });
    for (const n of [1, 2, 3])
      expect(listWords(nl, words.slice(0, n))).toBe(dutch.format(words.slice(0, n)));
    expect(listWords(en, [])).toBe("");
  });

  it("says what they drink and like, and nothing when nothing is known", () => {
    expect(tasteSentence(en, taste)).toBe(
      "Drinks mostly red. Likes wines that are full, firm, and dry.",
    );
    expect(tasteSentence(nl, taste)).not.toBe("");
    expect(tasteSentence(en, { ...taste, byType: [], structure: null })).toBe("");
  });

  it("writes an average as the language does", () => {
    expect(oneDecimal(4, "en")).toBe("4.0");
    expect(oneDecimal(4.25, "nl")).toMatch(/^4,[23]$/);
  });
});

describe("the ways in", () => {
  it("the row says who I am and what waits, or what it is for", () => {
    expect(entryLine(en, { handle: "ann" }, 1, 2)).toBe(
      "@ann · 1 new friend request · 2 wines recommended to you",
    );
    expect(entryLine(en, null, 0, 0)).toBe("Find friends and see each other's wines.");
  });

  it("the share sheet gets my code, with my account name when I have one", () => {
    expect(shareWords(en, { handle: null, code: "ABCD2345" })).toContain("ABCD2345");
    expect(shareWords(nl, { handle: "ann", code: "ABCD2345" })).toMatch(/@ann.*ABCD2345/);
  });
});

describe("every word the friends screens use is there in both languages", () => {
  const files = readdirSync(__dirname).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."));
  const source = files.map((f) => readFileSync(join(__dirname, f), "utf8")).join("\n");
  const literal = [...source.matchAll(/\bt\(\s*"([\w.]+)"/g)].map((m) => m[1]!);
  const either = [...source.matchAll(/"((?:mobile\.)?friends\.[\w.]+)"/g)].map((m) => m[1]!);
  // Keys built from data: every value they can take.
  const built = [
    ...SHARE_ITEMS.flatMap((i) => [
      `friends.share.${i}.title`,
      `friends.share.${i}.body`,
      `friends.notShared.${i}`,
    ]),
    ...["person", "request", "recommendation"].flatMap((k) => [
      `mobile.friends.report.kind.${k}`,
      `mobile.friends.report.next.${k}`,
    ]),
    ...["full", "light", "firm", "soft", "dry", "sweet", "fresh"].map(
      (w) => `friends.leaning.${w}`,
    ),
    ...["body", "tannin", "sweetness", "acidity"].flatMap((s) =>
      ["name", "low", "high"].map((part) => `insights.scales.${s}.${part}`),
    ),
  ];
  const keys = [...new Set([...literal, ...either, ...built])];
  const messageAt = (locale: Locale, key: string) =>
    key
      .split(".")
      .reduce<unknown>(
        (node, part) => (node as Record<string, unknown> | undefined)?.[part],
        catalog[locale],
      );

  it.each([...LOCALES])("in %s", (locale) => {
    expect(keys.length).toBeGreaterThan(80);
    expect(keys.filter((key) => typeof messageAt(locale, key) !== "string")).toEqual([]);
  });

  it("uses every word of its own", () => {
    const own = (node: unknown, path: string): string[] =>
      typeof node === "string"
        ? [path]
        : Object.entries(node as object).flatMap(([k, v]) => own(v, `${path}.${k}`));
    const mine = own(catalog.en.mobile.friends, "mobile.friends");
    expect(mine.filter((key) => !keys.includes(key))).toEqual([]);
  });
});
