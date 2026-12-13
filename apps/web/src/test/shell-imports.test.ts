import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * What every signed-in page carries: the error pages are client components that sit in the frame of every route,
 * so whatever they import is downloaded with every page, whether or not an error ever shows. Until Redesign 2.0
 * phase 2b the empty state took one constant (the stage colours) from the wine card's module, and with it the
 * card, the label picture and the cellar's data hooks: about 20 KB of script on every page for three class names.
 * These tests keep what the frame imports from the features down to plain modules.
 */
const src = path.resolve(__dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(src, file), "utf8");
const featureImports = (file: string) =>
  [...read(file).matchAll(/from "(@\/features\/[^"]+)"/g)].map((m) => m[1]!);

/** Modules of a feature with no component, hook or request in them: constants and pure functions only. */
const PLAIN = ["@/features/cellar/wine-visuals"];

const FRAME = [
  "app/error.tsx",
  "app/not-found.tsx",
  "app/(app)/error.tsx",
  "app/(app)/not-found.tsx",
  "ui/empty-state.tsx",
  "ui/app-shell/connection-notice.tsx",
];

describe("what the frame of every page imports", () => {
  it.each(FRAME)("%s takes nothing from a feature but plain modules", (file) => {
    expect(featureImports(file).filter((from) => !PLAIN.includes(from))).toEqual([]);
  });

  it.each(PLAIN)("%s is plain: no component, hook or request", (from) => {
    const text = read(from.replace("@/", "") + ".ts");
    const imports = [...text.matchAll(/^import (type )?.* from "([^"]+)";$/gm)];
    // only types come in, so importing it brings in nothing else
    expect(imports.filter((m) => !m[1]).map((m) => m[2])).toEqual([]);
  });
});
