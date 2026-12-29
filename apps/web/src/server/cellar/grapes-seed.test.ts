import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GRAPE_ALIASES, normalizeText, RED_GRAPES, WHITE_GRAPES } from "@cellr/domain";

const rowsOf = (file: string) => {
  const sql = readFileSync(new URL(`../../../../../supabase/${file}`, import.meta.url), "utf8");
  const text = "'((?:[^']|'')*)'";
  return [
    ...sql.matchAll(new RegExp(`\\(${text}, '(red|white)', (?:'\\{\\}'|array\\[(.*?)\\])\\)`, "g")),
  ].map(([, name, color, aliases]) => ({
    name: name!.replaceAll("''", "'"),
    color,
    aliases: [...(aliases ?? "").matchAll(new RegExp(text, "g"))].map((a) =>
      a[1]!.replaceAll("''", "'"),
    ),
  }));
};

/** The reference table as a new database is filled: the one place a grape is really saved in. */
const seed = rowsOf("seed/001_grapes.sql");
/** The rows a database that was filled before gets (the seed only fills a new one). */
const added = rowsOf("migrations/20270113000094_more_grapes.sql");

describe("the grapes and the database's own table", () => {
  it("are the same names and colours", () => {
    expect(seed.length).toBeGreaterThan(150);
    // one row per name as the database compares them: it keeps the first of two spellings
    const rows = new Map<string, string>();
    for (const { name, color } of seed) {
      const key = normalizeText(name);
      if (!rows.has(key)) rows.set(key, color!);
    }
    const ours = new Map([
      ...RED_GRAPES.map((g) => [normalizeText(g), "red"] as const),
      ...WHITE_GRAPES.map((g) => [normalizeText(g), "white"] as const),
    ]);
    expect([...ours].sort()).toEqual([...rows].sort());
    expect(ours.size).toBe(RED_GRAPES.length + WHITE_GRAPES.length);
  });

  it("are in the databases that were there before, too: 0094 has the seed's later rows, the same ones", () => {
    expect(added.length).toBeGreaterThan(300);
    expect(seed.slice(-added.length)).toEqual(added);
  });

  it("have one grape per name: no other name is a grape of its own, or another grape's", () => {
    const owner = new Map<string, string>();
    const twice: string[] = [];
    for (const { name, aliases } of seed) {
      const grape = normalizeText(name);
      for (const called of [name, ...aliases].map(normalizeText)) {
        if ((owner.get(called) ?? grape) !== grape) twice.push(called);
        owner.set(called, grape);
      }
    }
    expect(twice).toEqual([]);
  });

  it("have the same other names", () => {
    const theirs = Object.fromEntries(
      seed.filter((g) => g.aliases.length > 0).map((g) => [g.name, g.aliases]),
    );
    expect(GRAPE_ALIASES).toEqual(theirs);
  });
});
