import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The text colours of both skins against the surfaces they are drawn on, computed from the stylesheet itself
 * (WCAG 2.1 contrast, AA for small text: 4.5:1). The header of globals.css says the ratios "were computed, not
 * eyeballed"; this is that computation, kept. It exists because one pair slipped through until Redesign 2.0 phase
 * 2a: the third ink on a raised surface in Noir was 4.43:1.
 *
 * It proves the tokens, not every screen: a text colour on a surface this file does not name (a photo, the hero)
 * is the accessibility audits' business (e2e/, e2e-design/).
 */
const css = readFileSync(join(__dirname, "globals.css"), "utf8");

type Rgba = readonly [number, number, number, number];

function colour(text: string): Rgba {
  const value = text.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgb = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Number(rgb[4] ?? 1)];
  throw new Error(`not a colour this test reads: ${text}`);
}

/** `--name: light-dark(maison, noir);` as it stands in the stylesheet. */
function token(name: string, skin: 0 | 1): Rgba {
  const found = new RegExp(`--${name}:\\s*light-dark\\(([^;]+)\\);`).exec(css);
  if (!found) throw new Error(`--${name} is not a light-dark() token in globals.css`);
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of found[1]!) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  if (parts.length !== 2) throw new Error(`--${name} does not hold two colours`);
  return colour(parts[skin]!);
}

const over = (top: Rgba, under: Rgba): Rgba => [
  top[0] * top[3] + under[0] * (1 - top[3]),
  top[1] * top[3] + under[1] * (1 - top[3]),
  top[2] * top[3] + under[2] * (1 - top[3]),
  1,
];

function luminance(c: Rgba): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
}

function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SKINS = [
  ["Maison", 0],
  ["Noir", 1],
] as const;
const SURFACES = ["canvas", "surface", "raised"] as const;
/** Every token the app sets text in on a plain surface. */
const TEXT = ["ink", "ink-2", "ink-3", "accent-fg", "danger", "ok", "bronze"] as const;
const STAGES = ["young", "ready", "peak", "fading"] as const;
const AA = 4.5;

describe("text tokens against their surfaces", () => {
  for (const [skin, index] of SKINS) {
    for (const text of TEXT) {
      for (const surface of SURFACES) {
        it(`${skin}: ${text} on ${surface} is at least ${AA}:1`, () => {
          expect(contrast(token(text, index), token(surface, index))).toBeGreaterThanOrEqual(AA);
        });
      }
    }

    it(`${skin}: the label on a primary button is at least ${AA}:1`, () => {
      expect(contrast(token("accent-ink", index), token("accent", index))).toBeGreaterThanOrEqual(
        AA,
      );
    });

    for (const stage of STAGES) {
      for (const surface of SURFACES) {
        it(`${skin}: the ${stage} pill's word on its tint, over ${surface}, is at least ${AA}:1`, () => {
          const tint = over(token(`${stage}-bg`, index), token(surface, index));
          expect(contrast(token(`${stage}-ink`, index), tint)).toBeGreaterThanOrEqual(AA);
        });
      }
    }
  }

  it("the three inks keep their order in both skins: each one clearly quieter than the last", () => {
    for (const [, index] of SKINS) {
      const on = token("surface", index);
      const [first, second, third] = (["ink", "ink-2", "ink-3"] as const).map((name) =>
        contrast(token(name, index), on),
      ) as [number, number, number];
      expect(first).toBeGreaterThan(second * 1.5);
      expect(second).toBeGreaterThan(third * 1.25);
    }
  });

  it("the stylesheet's own figure for the third ink is the one computed here", () => {
    const lowest = Math.min(
      ...SKINS.flatMap(([, index]) =>
        SURFACES.map((surface) => contrast(token("ink-3", index), token(surface, index))),
      ),
    );
    const stated = /ink-3 ≥ ([\d.]+):1 on every surface/.exec(css);
    expect(stated, "the header of globals.css states the third ink's lowest ratio").not.toBeNull();
    expect(lowest).toBeGreaterThanOrEqual(Number(stated![1]));
    expect(lowest - Number(stated![1])).toBeLessThan(0.1);
  });
});
