import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MARK_LEADING, SHAPES, shapeFor } from "./bottle-shapes";

/**
 * The app's bottle against the web's: the same silhouettes, the same silhouette per kind of wine and the same mark on
 * the label. The web's files are read as text, not imported (the app imports nothing from apps/web).
 */
const WEB = join(__dirname, "..", "..", "..", "web", "src");
const glyph = readFileSync(join(WEB, "ui", "bottle-glyph.tsx"), "utf8");
const visuals = readFileSync(join(WEB, "features", "cellar", "wine-visuals.ts"), "utf8");

describe("the bottle is the web's", () => {
  it.each(Object.entries(SHAPES))("draws the %s shape with the web's numbers", (name, k) => {
    const block = new RegExp(`${name}: \\{([\\s\\S]*?)\\n  \\}`).exec(glyph)?.[1] ?? "";
    expect(block).toContain(`body: "${k.body}"`);
    expect(block).toContain(`neck: [${k.neck.join(", ")}]`);
    expect(block).toContain(`foilEnd: ${k.foilEnd}`);
    expect(block).toContain(`wall: [${k.wall.join(", ")}]`);
    expect(block).toContain(`label: { y: ${k.label.y}, h: ${k.label.h} }`);
    expect(block).toContain(`gloss: { y: ${k.gloss.y}, h: ${k.gloss.h} }`);
  });

  it("gives each kind of wine the web's silhouette", () => {
    expect(visuals).toContain('type === "sparkling"\n    ? "champagne"');
    expect(visuals).toContain('type === "red" || type === "fortified"\n      ? "bordeaux"');
    expect(shapeFor("sparkling")).toBe("champagne");
    expect(shapeFor("red")).toBe("bordeaux");
    expect(shapeFor("fortified")).toBe("bordeaux");
    expect(shapeFor("white")).toBe("burgundy");
    expect(shapeFor("rose")).toBe("burgundy");
  });

  it("prints the domain's mark, as the web does, on lines at the web's heights", () => {
    expect(visuals).toContain('export { labelMark } from "@cellr/domain";');
    const own = readFileSync(join(__dirname, "bottle.tsx"), "utf8");
    expect(own).toContain('import { labelMark, markWidth, type WineType } from "@cellr/domain";');
    for (const source of [glyph, own]) {
      expect(source).toContain('const lines = (mark ?? "").trim().split("\\n");');
      expect(source).toContain('Math.min(6.2, (lw - 4) / (markWidth(lines.join("\\n")) * 0.8))');
    }
    expect(glyph).toContain(
      `y={k.label.y + k.label.h * 0.52 - (lines.length - 1 - i) * ${MARK_LEADING}}`,
    );
    expect(own).toContain(
      "y={k.label.y + k.label.h * 0.52 - (lines.length - 1 - i) * MARK_LEADING}",
    );
    // the upper of two lines stays under the label's own line, at the largest letters
    for (const { label } of Object.values(SHAPES))
      expect(label.h * 0.52 - MARK_LEADING - 6.2).toBeGreaterThan(label.h * 0.2 + 0.9);
  });
});
