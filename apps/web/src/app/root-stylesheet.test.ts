import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/**
 * The classes that only the Redesign 2.0 screen prototypes use stay out of the stylesheet every route loads
 * (docs/sprints/redesign-2/MERGE-PREFLIGHT.md: they were 3.3 KB of every first visit). This is the wiring that keeps
 * it so; the measurement itself is e2e/redesign-perf.spec.ts (PARTS=weight).
 */
describe("the stylesheet every route loads", () => {
  it("is root.css: globals.css, with the prototypes' sources left out", () => {
    expect(read("./layout.tsx")).toContain('import "./root.css";');
    expect(read("./layout.tsx")).not.toContain("globals.css");
    const root = read("./root.css");
    expect(root).toContain('@import "./globals.css";');
    expect(root).toContain('@source not "../features/design/prototypes";');
  });

  it("globals.css itself excludes nothing: the prototypes' sheet reads it and would inherit an exclusion", () => {
    expect(read("./globals.css")).not.toMatch(/@source\s+not/);
  });

  it("the prototypes bring the whole utilities layer themselves, and nothing else", () => {
    expect(read("./design/prototypes/layout.tsx")).toContain(
      'import "@/features/design/prototypes/prototypes.css";',
    );
    const sheet = read("../features/design/prototypes/prototypes.css");
    const rules = sheet.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    expect(rules.split("\n").map((line) => line.trim())).toEqual([
      '@reference "../../../app/globals.css";',
      '@import "tailwindcss/utilities.css" layer(utilities);',
    ]);
  });
});
