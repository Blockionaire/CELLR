import type { WineType } from "@cellr/domain";

/**
 * The bottle's drawing as data, kept apart from the component so bottle.test.ts can hold it against the web's
 * (apps/web/src/ui/bottle-glyph.tsx, apps/web/src/features/cellar/wine-visuals.ts) under Node.
 */

export type BottleShape = "bordeaux" | "burgundy" | "champagne";

interface ShapeSpec {
  body: string;
  /** The neck's x-range, and where the capsule ends. */
  neck: [number, number];
  foilEnd: number;
  /** The body's x-range. */
  wall: [number, number];
  label: { y: number; h: number };
  gloss: { y: number; h: number };
}

/** The web's silhouettes, in one 100 × 320 box so they line up in rows and racks. */
export const SHAPES: Record<BottleShape, ShapeSpec> = {
  bordeaux: {
    body: "M43 6H57V84C57 104 78 112 78 140V300Q78 312 66 312H34Q22 312 22 300V140C22 112 43 104 43 84Z",
    neck: [43, 57],
    foilEnd: 54,
    wall: [22, 78],
    label: { y: 176, h: 100 },
    gloss: { y: 130, h: 166 },
  },
  burgundy: {
    body: "M43 6H57V96C57 130 79 142 79 178V300Q79 312 67 312H33Q21 312 21 300V178C21 142 43 130 43 96Z",
    neck: [43, 57],
    foilEnd: 56,
    wall: [21, 79],
    label: { y: 196, h: 92 },
    gloss: { y: 160, h: 140 },
  },
  champagne: {
    body: "M42 6H58V70C58 100 84 118 84 168V298Q84 312 70 312H30Q16 312 16 298V168C16 118 42 100 42 70Z",
    neck: [42, 58],
    foilEnd: 92,
    wall: [16, 84],
    label: { y: 188, h: 98 },
    gloss: { y: 150, h: 150 },
  },
};

/** Which silhouette suits which wine (the web's wine-visuals.ts). */
export const shapeFor = (type: WineType): BottleShape =>
  type === "sparkling"
    ? "champagne"
    : type === "red" || type === "fortified"
      ? "bordeaux"
      : "burgundy";

const HOUSE_PREFIX =
  /^(ch[âa]teau|domaine|dom\.?|maison|bodegas?|weingut|tenuta|cantina|castello|clos|quinta|herdade|cave|the)\s+/i;

/** The short producer mark typeset on a bottle: "Château Léoville-Barton" → "LÉOVILLE" (the web's labelMark). */
export function labelMark(producer: string, wine: string): string {
  const base = (producer || wine).trim().replace(HOUSE_PREFIX, "");
  return (base.split(/[\s,–-]+/)[0] ?? "").toUpperCase().slice(0, 12);
}
