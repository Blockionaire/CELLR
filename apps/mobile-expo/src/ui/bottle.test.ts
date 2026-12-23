import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { labelMark, SHAPES, shapeFor } from "./bottle-shapes";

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

  it("prints the web's mark: the first word of the house, without its prefix", () => {
    const prefix = /const HOUSE_PREFIX =\s*(\/.*\/i);/.exec(visuals)?.[1];
    const own = /const HOUSE_PREFIX =\s*(\/.*\/i);/.exec(
      readFileSync(join(__dirname, "bottle-shapes.ts"), "utf8"),
    )?.[1];
    expect(prefix).toBeDefined();
    expect(own).toBe(prefix);
    expect(labelMark("Château Léoville-Barton", "Saint-Julien")).toBe("LÉOVILLE");
    expect(labelMark("Domaine Leflaive", "Puligny-Montrachet")).toBe("LEFLAIVE");
    expect(labelMark("", "Brunello di Montalcino")).toBe("BRUNELLO");
    expect(labelMark("Bodegas Vega Sicilia", "Único")).toBe("VEGA");
    expect(labelMark("Weingut Dr. Loosen", "Riesling")).toBe("DR.");
  });
});
