import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every page inside the app has a loading state of its own shape (Redesign 2.0 phase 2b). Until then one file,
 * `(app)/loading.tsx`, stood in for all of them: a title bar over six tall tiles, the cellar's grid, also on the way
 * to Insights or a wine. These tests keep a new page from quietly falling back to another page's shape.
 */
const app = path.resolve(__dirname, "(app)");

function pages(dir: string, found: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) pages(path.join(dir, entry.name), found);
    else if (entry.name === "page.tsx") found.push(dir);
  }
  return found;
}
const rel = (dir: string) => path.relative(app, dir) || ".";

/** The folder whose `loading.tsx` a first load of this page shows: the nearest one, going up. */
function nearestLoading(dir: string): string {
  let at = dir;
  while (!fs.existsSync(path.join(at, "loading.tsx"))) at = path.dirname(at);
  return at;
}

const all = pages(app);

describe("every page inside the app has a loading state of its own", () => {
  it("finds the pages", () => {
    expect(all.length).toBeGreaterThan(15);
    expect(all.map(rel)).toContain("cellar/[vintageId]");
  });

  it.each(all.map((dir) => [rel(dir), dir] as const))("%s", (name, dir) => {
    const from = rel(nearestLoading(dir));
    // Home's own file is the one at the top; no other page may end up there
    if (name === ".") expect(from).toBe(".");
    else expect(from, `${name} would show Home's loading state`).not.toBe(".");
  });

  // Coming from another part of the app, Next shows the loading state of the first segment that is new. A segment
  // with pages below it therefore has to look at the address, or a wine would load under the cellar's title.
  const parents = [...new Set(all.map((dir) => rel(dir).split("/")[0]!))].filter(
    (top) => top !== "." && all.filter((dir) => rel(dir).split("/")[0] === top).length > 1,
  );

  it("knows which segments hold more than one page", () => {
    expect(parents.sort()).toEqual(["cellar", "friends", "profile", "sommelier", "wishlist"]);
  });

  it.each(parents)("%s shows the shape of the page that is coming, not its own", (top) => {
    const source = fs.readFileSync(path.join(app, top, "loading.tsx"), "utf8");
    expect(source).toMatch(/^"use client";/);
    expect(source).toContain("usePathname()");
    // every deeper page with a loading file of its own is one of the shapes it can show
    for (const dir of all) {
      const name = rel(dir);
      if (name === top || !name.startsWith(top + "/")) continue;
      const own = rel(nearestLoading(dir));
      if (own === top) continue;
      expect(source, `${top}/loading.tsx does not know ${own}`).toContain(
        `"./${own.slice(top.length + 1)}/loading"`,
      );
    }
  });
});
