import { spacing } from "./tokens";

/**
 * From this text size on, words that stand beside something go under it, and nothing is cut short: beside it too
 * little width is left. iOS's largest size is about 3.1; without "Larger Accessibility Sizes" it ends at 1.35.
 */
export const LARGE_TEXT = 1.4;

/** How wide an item of a row that scrolls sideways is: with large text as much wider as its words, at most the page. */
export function shelfWidth(width: number, fontScale: number, screenWidth: number): number {
  if (fontScale < LARGE_TEXT) return width;
  return Math.max(width, Math.min(Math.round(width * fontScale), screenWidth - 2 * spacing.gutter));
}
