import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ONE_COLUMN_SCALE } from "../features/cellar/grid";
import { LARGE_TEXT, shelfWidth } from "./large-text-model";

describe("a row that scrolls sideways", () => {
  it("keeps its items' width up to iOS's ordinary sizes", () => {
    for (const scale of [0.8, 1, 1.35]) expect(shelfWidth(112, scale, 375)).toBe(112);
  });
  it("widens them with the words, never past the page, on a small and a large iPhone", () => {
    expect(shelfWidth(112, 1.4, 375)).toBe(157);
    expect(shelfWidth(112, 3.1, 375)).toBe(335);
    expect(shelfWidth(140, 3.1, 320)).toBe(280);
    expect(shelfWidth(112, 3.1, 440)).toBe(347);
  });
});

it("the cellar goes to one column at the same size", () => {
  expect(ONE_COLUMN_SCALE).toBe(LARGE_TEXT);
});

/** Read from the source, as the other wiring tests do: a screen cannot be drawn under Node. */
describe("words on a page", () => {
  const SRC = join(__dirname, "..");
  /** Where it is right, and why. */
  const CUT = [
    // Friends, which is not in version 1
    "features/friends/entry.tsx <Text numberOfLines={2}>",
    "features/friends/parts.tsx <Eyebrow numberOfLines={1}>",
    // the short label under a column, which large type draws as rows instead (LARGE_TYPE)
    "features/insights/charts.tsx <Text numberOfLines={1}>",
  ];

  it("are only cut to a number of lines while the type is not large, or cannot grow", () => {
    const found = (readdirSync(SRC, { recursive: true }) as string[])
      .filter((file) => file.endsWith(".tsx"))
      .flatMap((file) =>
        [
          ...readFileSync(join(SRC, file), "utf8").matchAll(
            /<(\w+)\b((?:[^<>]|=>)*?)numberOfLines=\{(\d+)\}((?:[^<>]|=>)*?)>/g,
          ),
        ]
          .filter(([all]) => !/maxFontSizeMultiplier|allowFontScaling=\{false\}/.test(all))
          .map(
            ([, name, , lines]) =>
              `${file.replaceAll("\\", "/")} <${name} numberOfLines={${lines}}>`,
          ),
      );
    expect(found.sort()).toEqual(CUT);
  });
});
