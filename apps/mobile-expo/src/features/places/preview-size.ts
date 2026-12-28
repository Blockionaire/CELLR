/**
 * HOW TALL THE NEW-PLACE PREVIEW IS (place-preview.tsx): a box of one fixed height, so a tap on "+" never moves the
 * controls under it, sized from the room the controls have. Plain TypeScript, so its test runs under Node.
 *
 * The room is the window less what the page or the sheet keeps for itself (pageChrome, sheetChrome: measured where the
 * app measures it, the safe-area insets and the tab bar). Of that the preview takes a share: less on a short phone,
 * less again with large text, where every control is taller, and never less than a picture that still shows the
 * shelves.
 */

/** iOS's navigation bar under the status bar, in points (a standard bar, no large title: ui/header.ts). */
export const NAV_BAR = 44;
/** iOS leaves this much of the page above a page sheet, under the status bar. */
export const SHEET_OFFSET = 10;
/** A sheet's own parts (ui/sheet.tsx): the grabber, the title row with its close button, the main button's bar. */
export const SHEET_OWN = 160;

/** What a page of the Places tab keeps: the status bar (the top inset), the navigation bar and the tab bar. */
export const pageChrome = (insets: { top: number }, tabBar: number): number =>
  insets.top + NAV_BAR + tabBar;

/** What a sheet keeps: the status bar and the page above it, its own parts, the home indicator. */
export const sheetChrome = (insets: { top: number; bottom: number }): number =>
  insets.top + SHEET_OFFSET + SHEET_OWN + insets.bottom;

/** A window shorter than this is a small phone (an iPhone SE is 667 points). */
export const SHORT_WINDOW = 740;
/** From this text size on (iOS's own scale) the controls need more of the room. */
export const LARGE_TEXT = 1.3;

export const SHARE = 0.4;
export const SHORT_SHARE = 0.32;
/** What large text leaves of the share. */
export const LARGE_TEXT_PART = 0.75;
/** The smallest box: below it a cooler's shelves no longer read as shelves. */
export const MIN_PREVIEW = 120;

export function previewHeight(
  window: { height: number; fontScale: number },
  /** pageChrome or sheetChrome. */
  chrome: number,
): number {
  const room = window.height - chrome;
  const share =
    (window.height < SHORT_WINDOW ? SHORT_SHARE : SHARE) *
    (window.fontScale >= LARGE_TEXT ? LARGE_TEXT_PART : 1);
  return Math.round(Math.max(MIN_PREVIEW, room * share));
}

/**
 * How much smaller a drawing is shown to fit its box: never larger than drawn, every part alike (spots, shelves, the
 * cooler's head and bars), so a cooler of 20 shelves is as whole as one of 4.
 */
export const fitScale = (
  drawing: { width: number; height: number },
  box: { width: number; height: number },
): number => Math.min(1, box.width / drawing.width, box.height / drawing.height);
