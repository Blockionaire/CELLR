import type { StorageKind, WineType } from "@cellr/domain";
import type { BottleShape, WineTint } from "@/ui/bottle-glyph";

/** Which silhouette suits which wine. Real label photos replace these later. */
export const shapeFor = (type: WineType): BottleShape =>
  type === "sparkling"
    ? "champagne"
    : type === "red" || type === "fortified"
      ? "bordeaux"
      : "burgundy";

export const STORAGE_KIND_ORDER: readonly StorageKind[] = [
  "fridge",
  "rack",
  "cabinet",
  "shelving",
  "wall",
  "other",
];

/** The house typeset on a bottle without a label photo, on one line or two: the same words as in the iPhone app. */
export { labelMark } from "@cellr/domain";

/** The stage behind a bottle: a pastel field on paper, a soft glow on noir. */
export const STAGE: Record<WineTint, string> = {
  red: "bg-stage-red",
  white: "bg-stage-white",
  rose: "bg-stage-rose",
  sparkling: "bg-stage-sparkling",
  orange: "bg-stage-orange",
  dessert: "bg-stage-dessert",
  fortified: "bg-stage-fortified",
};
