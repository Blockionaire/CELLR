import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeText } from "./cellar";
import {
  GRAPE_ALIASES,
  grapeNamed,
  MAX_GRAPES,
  readGrapes,
  RED_GRAPES,
  sameGrapes,
  splitGrapes,
  WHITE_GRAPES,
} from "./grapes";

/** The reference table as the database is filled: the one place a grape is really saved in. */
const seed = (() => {
  const sql = readFileSync(
    new URL("../../../supabase/seed/001_grapes.sql", import.meta.url),
    "utf8",
  );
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
})();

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

  it("have the same other names", () => {
    const theirs = Object.fromEntries(
      seed.filter((g) => g.aliases.length > 0).map((g) => [g.name, g.aliases]),
    );
    expect(GRAPE_ALIASES).toEqual(theirs);
  });
});

describe("grapeNamed", () => {
  it.each([
    ["Syrah", "Syrah"],
    ["SHIRAZ", "Syrah"],
    ["gruner veltliner", "Grüner Veltliner"],
    ["Spätburgunder", "Pinot Noir"],
    ["Pinot Nero", "Pinot Noir"],
    ["Mataro", "Mourvèdre"],
    ["Merlot 60%", "Merlot"],
    ["60 % Merlot", "Merlot"],
    ["Merlot (12,5%)", "Merlot"],
    // the table has both names: each stays what it is
    ["Garnacha", "Garnacha"],
    ["Grenache", "Grenache"],
    ["Pinot Grigio", "Pinot Grigio"],
  ])("%s is kept as %s", (written, name) => {
    expect(grapeNamed(written)).toBe(name);
  });

  it.each(["Cabernet", "Malvasia Nera", "Saperavi", "Calabrese", "Merlott", "", "60%"])(
    "%s is not a grape it knows",
    (written) => {
      expect(grapeNamed(written)).toBeNull();
    },
  );
});

describe("readGrapes", () => {
  it("says what is saved, under which name, and what it does not know", () => {
    expect(readGrapes("Shiraz 60%, Viognier & Saperavi")).toEqual({
      names: ["Syrah", "Viognier"],
      renamed: [{ written: "Shiraz", name: "Syrah" }],
      unknown: ["Saperavi"],
    });
  });

  it("keeps a grape once, whatever it is called, and capitals are not another name", () => {
    expect(readGrapes(["syrah", "Shiraz", "SYRAH"])).toEqual({
      names: ["Syrah"],
      renamed: [{ written: "Shiraz", name: "Syrah" }],
      unknown: [],
    });
  });

  it("has nothing to say about nothing", () => {
    const nothing = { names: [], renamed: [], unknown: [] };
    expect(readGrapes("")).toEqual(nothing);
    expect(readGrapes([" ", "100%"])).toEqual(nothing);
  });

  it("keeps at most as many as a wine can have", () => {
    expect(readGrapes([...RED_GRAPES]).names).toHaveLength(MAX_GRAPES);
  });
});

it("splits what a person types", () => {
  expect(splitGrapes("Syrah, Grenache en Mourvèdre / Cinsault\nCarignan (12,5%)")).toEqual([
    "Syrah",
    "Grenache",
    "Mourvèdre",
    "Cinsault",
    "Carignan",
  ]);
});

it("compares lists whatever the order", () => {
  expect(sameGrapes(["Merlot", "Malbec"], ["Malbec", "Merlot"])).toBe(true);
  expect(sameGrapes(["Merlot"], ["Malbec", "Merlot"])).toBe(false);
});
