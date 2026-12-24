/**
 * How the cellar lays out its wines (cellar-screen.tsx, wine-card.tsx): the web's grid of two columns of cards, or
 * the list. Pure, so the rules are tested without a phone.
 */

export type CellarView = "grid" | "list";

/** From this text size on, one card a row: two columns would leave each name a word a line. */
export const ONE_COLUMN_SCALE = 1.4;
/** The space between two columns of cards, and the screen's edge, in points. */
export const COLUMN_GAP = 16;
export const GUTTER = 20;
/** In one column a 4:5 picture would fill the screen: it is never taller than this. */
export const MAX_PICTURE = 320;

/**
 * Where the note that the list may be out of date goes: pinned above the list, so it is seen however far the list
 * scrolled; in the list's header at the largest text sizes, where a pinned note would leave a small phone little room
 * for wines; nowhere while offline, when the offline line already says the same.
 */
export function staleNoteAt(
  failed: boolean,
  offline: boolean,
  fontScale: number,
): "above" | "header" | null {
  if (!failed || offline) return null;
  return fontScale >= ONE_COLUMN_SCALE ? "header" : "above";
}

/** The view the cellar opens in: the web's grid, or the list from the largest text sizes on. */
export const startView = (fontScale: number): CellarView =>
  fontScale >= ONE_COLUMN_SCALE ? "list" : "grid";

export interface GridLayout {
  columns: 1 | 2;
  /** A card's width, and its picture's height (4:5 of it, at most `MAX_PICTURE`), in points. */
  cardWidth: number;
  pictureHeight: number;
}

export function gridLayout(screenWidth: number, fontScale: number): GridLayout {
  const columns = fontScale >= ONE_COLUMN_SCALE ? 1 : 2;
  const cardWidth = Math.max(
    0,
    Math.floor((screenWidth - GUTTER * 2 - COLUMN_GAP * (columns - 1)) / columns),
  );
  return {
    columns,
    cardWidth,
    pictureHeight: Math.min(Math.round((cardWidth * 5) / 4), MAX_PICTURE),
  };
}

/**
 * What the list draws at first and per batch. A FlatList with columns counts rows, not wines: four rows of two cards
 * are eight wines, about two screens on a phone, where a dozen list rows are about one and a half.
 */
export function renderCounts(view: CellarView, columns: 1 | 2): { initial: number; batch: number } {
  if (view === "grid") return columns === 2 ? { initial: 4, batch: 4 } : { initial: 3, batch: 3 };
  return { initial: 12, batch: 10 };
}

/**
 * The lines of the cellar's list: one wine a line in the list, `columns` cards a line in the grid. One FlatList
 * draws both, so switching between them keeps the list, its header and the switch VoiceOver is on (a FlatList
 * cannot change its columns in place, and a new one would start over).
 */
export function linesOf<T extends { vintageId: string }>(
  items: readonly T[],
  view: CellarView,
  columns: 1 | 2,
): { key: string; items: readonly T[] }[] {
  const size = view === "grid" ? columns : 1;
  const lines: { key: string; items: readonly T[] }[] = [];
  for (let i = 0; i < items.length; i += size) {
    const line = items.slice(i, i + size);
    lines.push({ key: line.map((item) => item.vintageId).join("|"), items: line });
  }
  return lines;
}
