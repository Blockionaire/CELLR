import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The page the service worker shows when there is no connection is one static file with everything inline
 * (public/offline.html, written by `pnpm offline-page`). It cannot load the app's stylesheet, so it carries a copy
 * of the colours it uses. That copy had drifted: until Redesign 2.0 phase 2b it showed a neutral black and a
 * burgundy button in Noir, where the app is wine-black with brass. These tests keep the copy honest.
 */
const web = path.resolve(__dirname, "../..");
const page = fs.readFileSync(path.join(web, "public/offline.html"), "utf8");
const css = fs.readFileSync(path.join(web, "src/app/globals.css"), "utf8");

const root = page.match(/:root\{([^}]*)\}/)?.[1] ?? "";
// split on the semicolons between declarations (none of the values holds one)
const carried = new Map(
  root
    .split(";")
    .filter((d) => d.startsWith("--"))
    .map((d) => {
      const at = d.indexOf(":");
      return [d.slice(2, at), d.slice(at + 1)] as const;
    }),
);
const inApp = (name: string) =>
  css.match(new RegExp(`^\\s*--${name}:\\s*([^;]+);`, "m"))?.[1]?.trim();

describe("the offline page wears the app's colours", () => {
  it("carries the tokens it draws with", () => {
    for (const name of ["canvas", "ink", "ink-2", "accent", "accent-ink", "accent-fg"])
      expect(carried.has(name), name).toBe(true);
  });

  it.each([...carried.keys()])("--%s is the value in the app's stylesheet", (name) => {
    expect(inApp(name), `globals.css has no --${name}`).toBeDefined();
    expect(carried.get(name)).toBe(inApp(name));
  });

  it("uses no token it does not carry", () => {
    const used = new Set([...page.matchAll(/var\(--([a-z0-9-]+)\)/g)].map((m) => m[1]));
    for (const name of used) expect(carried.has(name!), name).toBe(true);
  });

  it("follows the device's theme, as the app does without a choice", () => {
    expect(root).toContain("color-scheme:light dark");
    expect(carried.get("canvas")).toMatch(/^light-dark\(/);
  });

  it("stays one file: no script, nothing fetched", () => {
    expect(page).not.toMatch(/<script/i);
    expect(page).not.toMatch(/<link/i);
    // a clip path inside the drawing and the embedded fonts are the only url()s
    expect(/url\((?!data:|#)/.test(page)).toBe(false);
  });
});
