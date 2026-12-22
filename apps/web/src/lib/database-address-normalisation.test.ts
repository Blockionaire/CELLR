import { describe, expect, it } from "vitest";
import { databaseAddressIn, normalizedDatabaseAddress } from "./smart-cellar-write-target";

/**
 * Characters nobody sees in a pasted value: spaces and line breaks of every kind, controls, and the format and
 * ignorable characters (byte order mark, zero-width space and joiners, direction marks, fillers). The isolation tests
 * put a sample of them around production's address (database-isolation.test.ts, public-env.test.ts).
 */
const INVISIBLE = [
  " ",
  "\t",
  "\n",
  "\r",
  "\u0000",
  "\u007F",
  "\u0085", // next line
  "\u00A0", // no-break space
  "\u00AD", // soft hyphen
  "\u034F", // combining grapheme joiner
  "\u061C", // Arabic letter mark
  "\u115F", // Hangul choseong filler
  "\u1680",
  "\u180E", // Mongolian vowel separator
  "\u2000",
  "\u2007", // figure space
  "\u200A",
  "\u200B", // zero-width space
  "\u200C", // zero-width non-joiner
  "\u200D", // zero-width joiner
  "\u200E", // left-to-right mark
  "\u200F", // right-to-left mark
  "\u2028", // line separator
  "\u2029", // paragraph separator
  "\u202A",
  "\u202E", // right-to-left override
  "\u202F", // narrow no-break space
  "\u205F",
  "\u2060", // word joiner
  "\u2066",
  "\u2069",
  "\u3000", // ideographic space
  "\u3164", // Hangul filler
  "\uFE0F", // variation selector
  "\uFEFF", // byte order mark
  "\uFFA0", // halfwidth Hangul filler
];

const ADDRESS = "https://abcdefghijklmnopqrst.supabase.co";
const code = (char: string) =>
  `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

describe("normalizedDatabaseAddress", () => {
  it("removes every invisible character at either end", () => {
    for (const char of INVISIBLE) {
      expect(normalizedDatabaseAddress(`${char}${ADDRESS}`), code(char)).toBe(ADDRESS);
      expect(normalizedDatabaseAddress(`${ADDRESS}${char}`), code(char)).toBe(ADDRESS);
      expect(normalizedDatabaseAddress(`${char}${char}${ADDRESS}${char}`), code(char)).toBe(
        ADDRESS,
      );
    }
    expect(normalizedDatabaseAddress(`${INVISIBLE.join("")}${ADDRESS}${INVISIBLE.join("")}`)).toBe(
      ADDRESS,
    );
  });

  it("changes nothing inside the address (the URL parser reads that, as the clients' requests do)", () => {
    for (const inside of [
      "https://abc\u200Bdef.supabase.co",
      "https://abc.supabase.co/a b",
      ADDRESS,
    ])
      expect(normalizedDatabaseAddress(inside)).toBe(inside);
  });

  it("an address that is nothing but invisible characters is no address", () => {
    expect(normalizedDatabaseAddress(undefined)).toBeUndefined();
    expect(normalizedDatabaseAddress("")).toBeUndefined();
    for (const char of INVISIBLE)
      expect(normalizedDatabaseAddress(char), code(char)).toBeUndefined();
    expect(normalizedDatabaseAddress(INVISIBLE.join(""))).toBeUndefined();
  });

  it("is the same the second time (every reader may apply it again)", () => {
    for (const char of INVISIBLE) {
      const once = normalizedDatabaseAddress(`${char}${ADDRESS}${char}`);
      expect(normalizedDatabaseAddress(once)).toBe(once);
    }
  });

  it("reads NEXT_PUBLIC_SUPABASE_URL", () => {
    expect(databaseAddressIn({ NEXT_PUBLIC_SUPABASE_URL: `\uFEFF${ADDRESS}\n` })).toBe(ADDRESS);
    expect(databaseAddressIn({})).toBeUndefined();
  });
});
