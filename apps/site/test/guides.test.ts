import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guideAddress, STYLES } from "../src/guides";

const folder = new URL("../src/content/guides/", import.meta.url);
const ids = readdirSync(folder).map((file) => file.replace(/\.md$/, ""));
const addresses = new Set([
  "/",
  "/guides",
  "/privacy",
  "/terms",
  "/support",
  ...ids.map(guideAddress),
]);

// The fields at the top of a guide are checked by the build (src/content.config.ts). This is what the build does not see.
describe("the wine guides", () => {
  it.each(ids)("%s: its links lead somewhere", (id) => {
    const text = readFileSync(new URL(`${id}.md`, folder), "utf8");
    const links = [...text.matchAll(/\]\((\/[^)#]*)/g)].map((match) => match[1] ?? "");
    const broken = links.filter(
      (link) => !addresses.has(link) && !existsSync(new URL(`../public${link}`, import.meta.url)),
    );
    expect(broken).toEqual([]);
  });

  it("the calculator names guides that exist, and years in the right order", () => {
    expect(STYLES.filter((style) => !ids.includes(style.guide))).toEqual([]);
    expect(STYLES.filter((style) => style.from >= style.until)).toEqual([]);
    expect(new Set(STYLES.map((style) => style.id)).size).toBe(STYLES.length);
  });
});
