/** The weights CELLR draws its SF Symbols in. */
export type IconWeight = "thin" | "light" | "regular" | "medium" | "semibold";

/** From this size a symbol is drawn thin; below it light, because a thin small symbol gets lost. */
export const THIN_FROM = 20;

/**
 * The weight of a symbol, as the owner chose: thin, the way iOS draws large symbols. A small symbol is light, and
 * with Bold Text on (Settings › Accessibility) a symbol is regular, so it is never fainter than the text beside it.
 * A weight given on purpose (a close button, − and +) always wins.
 */
export function iconWeight(size: number, boldText: boolean, chosen?: IconWeight): IconWeight {
  if (chosen) return chosen;
  if (boldText) return "regular";
  return size >= THIN_FROM ? "thin" : "light";
}
