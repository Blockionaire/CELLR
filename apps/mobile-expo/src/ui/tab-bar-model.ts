/** The tab bar's measures and arithmetic (ui/tab-bar.tsx). Plain TypeScript, so its test runs under Node. */

/** The web's `h-16`: every tab is this high and a fifth of the screen wide, well over 44 points on every iPhone. */
export const BAR_HEIGHT = 64;

/** The web's soft pill behind the chosen tab's symbol (`h-8 w-14`). */
export const PILL = { width: 56, height: 32 } as const;

/** Between the symbol's row and the label, and the label's own line: together they stand in the middle of the bar. */
export const LABEL_GAP = 4;
export const LABEL_LINE = 14;
export const PILL_TOP = (BAR_HEIGHT - PILL.height - LABEL_GAP - LABEL_LINE) / 2;

/** The Scan button: a disc of 56 in a ring of 4 in the page's colour, lifted 24 out of its row. */
export const DISC = 56;
export const RING = 4;
export const DISC_LIFT = 24;

/**
 * How much of the page's own colour lies over the blur behind the bar, of 255. The web has 95 %, because its quiet tab
 * labels must stay readable over anything; these labels are a step darker (ink2), which leaves room for more glass at
 * the same contrast. tab-bar-model.test.ts holds it to 4.5:1 with pure black and pure white behind it.
 */
export const VEIL = { light: "d1", dark: "d1" } as const;

/** The left edge of the pill for the tab at `index` of `count`, in a bar `width` wide. */
export const pillLeft = (index: number, count: number, width: number): number =>
  ((index + 0.5) * width) / count - PILL.width / 2;
