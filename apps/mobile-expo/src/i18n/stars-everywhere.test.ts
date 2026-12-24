import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every number of stars the app writes goes through the one formatter (stars.ts): a raw number in a message's
 * `{stars}` or `{average}` would show "4" for 4.0 and a point in Dutch. This reads every translated message call in
 * the app's source and lists the ones that pass anything else.
 */
const root = join(__dirname, "..");
const FORMATTED = /\b(starsNumber|scoreNumber|bandNumber)\(|\bnumber\.(stars|score)\(/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** `t("key", { … })`, with the values object of each call. */
const CALL = /\b\w+\(\s*[`"'][\w.${}`]+[`"'],\s*\{([^{}]*)\}/g;
const VALUE = /\b(stars|average)\s*(?::\s*([^,]+?))?\s*(?:,|$)/g;

export function rawStars(text: string): string[] {
  const found: string[] = [];
  for (const call of text.matchAll(CALL)) {
    for (const value of (call[1] ?? "").matchAll(VALUE)) {
      const expression = (value[2] ?? value[1] ?? "").trim();
      if (!FORMATTED.test(expression)) found.push(`${value[1]}: ${expression}`);
    }
  }
  return found;
}

describe("a number of stars in a message", () => {
  it("is found when raw, and not when formatted", () => {
    expect(rawStars('t("tasting.rated", { stars: o.average })')).toEqual(["stars: o.average"]);
    expect(rawStars('t("x", {\n  average: facts.average,\n  count: 2,\n})')).toEqual([
      "average: facts.average",
    ]);
    expect(rawStars('t("x", { stars })')).toEqual(["stars: stars"]);
    expect(rawStars('t("x", { stars: starsNumber(t, s.average) })')).toEqual([]);
    expect(rawStars('t("x", { average: a === null ? "—" : starsNumber(t, a) })')).toEqual([]);
    expect(rawStars('t("x", { stars: number.score(score) })')).toEqual([]);
  });

  it("always goes through the one formatter, everywhere in the app", () => {
    const raw = sources(root).flatMap((path) =>
      rawStars(readFileSync(path, "utf8")).map((hit) => `${relative(root, path)}: ${hit}`),
    );
    expect(raw).toEqual([]);
  });
});
