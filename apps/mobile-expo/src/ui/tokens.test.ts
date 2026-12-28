import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  artWine,
  durations,
  fonts,
  hero,
  labelPaper,
  maison,
  noir,
  radii,
  shadows,
  spacing,
  typeScale,
  wineTints,
} from "./tokens";

/**
 * The app's tokens against the web's stylesheet, value by value: a colour, radius, space, size or duration changed on
 * one side and not the other fails here. The stylesheet is read as a file, not imported (the app imports nothing
 * from apps/web).
 */
const WEB = join(__dirname, "..", "..", "..", "web", "src", "app");
const css = ["globals.css", "design-system-2.css"]
  .map((file) => readFileSync(join(WEB, file), "utf8"))
  .join("\n");

type Rgba = readonly [number, number, number, number];

function colour(text: string): Rgba {
  const value = text.trim().toLowerCase();
  if (value === "transparent") return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]{6})$/.exec(value);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  // CSS writes `rgb(r g b / a)`, the app `rgba(r, g, b, a)`: both read as the same four numbers.
  const rgb = /^rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)(?:\s*[/,]\s*([\d.]+))?\)$/.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Number(rgb[4] ?? 1)];
  throw new Error(`not a colour this test reads: ${text}`);
}

const kebab = (name: string) => name.replace(/([A-Z0-9])/g, (c) => `-${c.toLowerCase()}`);

/** The declaration `--name: …;` (the first one: the base rule, not a media override). */
function declaration(name: string): string {
  const found = new RegExp(`--${name}:\\s*([^;]+);`).exec(css);
  if (!found) throw new Error(`--${name} is not declared in the web's stylesheet`);
  return found[1]!.trim();
}

/** `light-dark(maison, noir)` split at its top-level comma, or the one value both skins share. */
function skins(name: string): [string, string] {
  const value = declaration(name);
  const inner = /^light-dark\(([\s\S]+)\)$/.exec(value)?.[1];
  if (!inner) return [value, value];
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) return [inner.slice(0, i), inner.slice(i + 1)];
  }
  throw new Error(`--${name} does not hold two values`);
}

const px = (value: string): number => {
  const found = /^([\d.]+)(px|rem)$/.exec(value.trim());
  if (!found) throw new Error(`not a length this test reads: ${value}`);
  return Number(found[1]) * (found[2] === "rem" ? 16 : 1);
};
const ms = (value: string): number => {
  const found = /^(\d+)ms$/.exec(value.trim());
  if (!found) throw new Error(`not a duration this test reads: ${value}`);
  return Number(found[1]);
};

describe("the design tokens match the web's stylesheet", () => {
  it.each(Object.keys(maison))("%s is the web's colour in Maison and in Noir", (key) => {
    const [light, dark] = skins(kebab(key));
    expect(colour(maison[key as keyof typeof maison])).toEqual(colour(light));
    expect(colour(noir[key as keyof typeof noir])).toEqual(colour(dark));
  });

  it("gives Noir exactly the colours Maison has", () => {
    expect(Object.keys(noir).sort()).toEqual(Object.keys(maison).sort());
  });

  it.each(Object.entries(wineTints))("%s is the web's wine tint", (key, value) => {
    const [light, dark] = skins(kebab(key));
    expect(light).toBe(dark);
    expect(colour(value)).toEqual(colour(light));
  });

  it.each(Object.entries(hero))("the hero's %s is the web's", (key, value) => {
    expect(colour(value)).toEqual(colour(declaration(`hero-${key}`)));
  });

  it.each(Object.entries(artWine))("the wine stage's %s is the web's", (key, value) => {
    expect(colour(value)).toEqual(colour(declaration(`art-wine-${key}`)));
  });

  it.each(Object.entries(radii).filter(([key]) => key !== "pill"))(
    "the %s radius is the web's",
    (key, value) => expect(value).toBe(px(declaration(`radius-${key}`))),
  );

  it("takes the gutter, the section gap and the card padding from the web's phone layout", () => {
    expect(spacing.gutter).toBe(px(declaration("gutter")));
    expect(spacing.section).toBe(px(declaration("section-gap")));
    expect(spacing.cardSm).toBe(px(declaration("spacing-card-sm")));
    expect(spacing.card).toBe(px(declaration("spacing-card")));
    expect(spacing.cardLg).toBe(px(declaration("spacing-card-lg")));
  });

  it.each(Object.entries(typeScale))("the %s type size is the web's", (key, value) => {
    expect(value.fontSize).toBe(px(declaration(`text-${key}`)));
    expect(value.lineHeight).toBe(px(declaration(`text-${key}--line-height`)));
  });

  it.each(Object.entries(durations))("the %s duration is the web's", (key, value) => {
    expect(value).toBe(ms(declaration(`dur-${key}`)));
  });

  it("uses the web's two families: Geist for text, Instrument Serif for display", () => {
    expect(declaration("font-sans")).toMatch(/^"Geist Variable"/);
    expect(declaration("font-display")).toContain('"Instrument Serif"');
    expect(fonts.sans).toMatch(/^Geist_/);
    expect(fonts.display).toMatch(/^InstrumentSerif_/);
  });

  it("prints a bottle's label in the web's paper and ink", () => {
    const glyph = readFileSync(join(WEB, "..", "ui", "bottle-glyph.tsx"), "utf8");
    const constant = (name: string) =>
      new RegExp(`const ${name} = "(#[0-9a-fA-F]{6})"`).exec(glyph)?.[1] ?? "missing";
    expect(colour(labelPaper.paper)).toEqual(colour(constant("PAPER")));
    expect(colour(labelPaper.ink)).toEqual(colour(constant("PAPER_INK")));
  });
});

describe("the web's depth", () => {
  /** "0 1px 0 rgba(60, 36, 20, 0.08), 0 10px 22px -14px …" as layers of [offsets, colour]. */
  const layers = (text: string) =>
    [...text.matchAll(/((?:-?\d+(?:px)?\s+){2,3}-?\d+(?:px)?)\s+(rgba?\([^)]*\))/g)].map(
      ([, offsets, paint]) => [offsets!.trim().replace(/\s+/g, " "), colour(paint!)] as const,
    );

  it("the raised shadow is the web's --shadow-raised on paper (none on noir)", () => {
    const web = [
      ...declaration("shadow-raised").matchAll(
        /((?:-?\d+(?:px)?\s+){2,3}-?\d+(?:px)?)\s+light-dark\((rgba?\([^)]*\)),\s*transparent\)/g,
      ),
    ].map(([, offsets, paint]) => [offsets!.trim().replace(/\s+/g, " "), colour(paint!)] as const);
    expect(web).toHaveLength(2);
    expect(layers(shadows.raised)).toEqual(web);
  });

  it.each(["floating", "overlay"] as const)("the %s level is the web's, in both skins", (level) => {
    const web = declaration(`shadow-${level}`)
      .split(/,\s*(?=0 )/)
      .map((layer) => {
        const found = /^([^l]+?)\s+light-dark\((.+)\)$/.exec(layer.trim());
        if (!found) throw new Error(`not a layer this test reads: ${layer}`);
        const [light, dark] = found[2]!.split(/,\s*/);
        return { offsets: found[1]!, light: colour(light!), dark: colour(dark!) };
      });
    for (const skin of ["light", "dark"] as const)
      expect(layers(shadows[level][skin])).toEqual(
        web.filter((layer) => layer[skin][3] > 0).map((layer) => [layer.offsets, layer[skin]]),
      );
  });

  it("the glow is the web's `glow`: 28 points of --glow on noir (none on paper)", () => {
    const [paper, night] = skins("glow");
    expect(colour(paper)).toEqual([0, 0, 0, 0]);
    expect(/box-shadow:\s*0 0 28px var\(--glow\)/.test(css)).toBe(true);
    expect(layers(shadows.glow)).toEqual([["0 0 28px", colour(night)]]);
  });
});
