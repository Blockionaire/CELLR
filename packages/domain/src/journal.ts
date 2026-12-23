import { normalizeText, type WineType } from "./cellar";
import type { ImageRef } from "./image";
import type { Descriptor } from "./tasting";

/**
 * MY TASTING JOURNAL: what the signed-in person wrote about the wines they opened in their active household.
 * Personal: only their own tastings, never another member's or another household's. Read from the existing
 * tastings (stars stored 1..10 as half stars), never a second copy.
 */
export interface JournalEntry {
  tastingId: string;
  vintageId: string;
  wineId: string;
  /** The bottle it was written about; null for an old tasting whose bottle was deleted. */
  bottleId: string | null;
  /** The bottle is still opened in this household, so the existing rating sheet can change this tasting. */
  editable: boolean;
  /** The household still has this wine and vintage (in the cellar or opened), so its page opens. */
  wineAvailable: boolean;
  producer: string;
  wineName: string;
  year: number | null;
  type: WineType;
  /** The bottle's own label photo, when it has one. */
  image: ImageRef | null;
  /** 1..10 (half stars), or null when only words or a note were left. */
  score: number | null;
  descriptors: Descriptor[];
  note: string | null;
  tastedAt: string;
}

/** Over all of this person's tastings in the household (not only the entries shown). */
export interface JournalSummary {
  entries: number;
  /** Tastings with stars. */
  scored: number;
  /** Different wines tasted (two vintages of one wine are one wine). */
  wines: number;
  /** Mean in stars, one decimal; null without any stars. */
  average: number | null;
  /**
   * How many tastings in each half-star band, lowest first: index i holds scores from (i + 1) / 2 stars up to (but
   * not including) the next band, so 4.0–4.4 stars is one band and 4.5–4.9 the next; index 9 is exactly five.
   */
  distribution: number[];
}

export interface JournalView {
  /** False until the tastings database step has been taken. */
  ready: boolean;
  /** Newest first, at most JOURNAL_LIMIT. */
  entries: JournalEntry[];
  /** True when there are more tastings than were loaded. */
  truncated: boolean;
  summary: JournalSummary;
}

/** At most this many entries are loaded for the journal (the summary still counts every tasting). */
export const JOURNAL_LIMIT = 500;

export function summarizeJournal(
  rows: ReadonlyArray<{ wineId: string; score: number | null }>,
): JournalSummary {
  const distribution = Array.from({ length: 10 }, () => 0);
  let sum = 0;
  let scored = 0;
  for (const r of rows) {
    if (r.score === null || r.score < 1 || r.score > 10) continue;
    // Tenths of a star fall in their band (4.4 stars is 4.0–4.4, never rounded up to 4.5).
    distribution[Math.min(9, Math.max(0, Math.floor(r.score + 1e-9) - 1))]! += 1;
    sum += r.score;
    scored += 1;
  }
  return {
    entries: rows.length,
    scored,
    wines: new Set(rows.map((r) => r.wineId)).size,
    average: scored > 0 ? Math.round((sum / scored) * 5) / 10 : null,
    distribution,
  };
}

/** A half-star band of the distribution, in words: "4–4.4", "4.5–4.9", and "5" on its own. */
export const starBand = (index: number): string => {
  const from = (index + 1) / 2;
  return index === 9 ? "5" : `${from}–${(from + 0.4).toFixed(1)}`;
};

/**
 * What the Home card says about my ratings: how many different wines I rated and the mean over them (one point
 * per wine, like the taste profile), in stars.
 */
export function myRatingSummary(rows: ReadonlyArray<{ wineId: string; score: number | null }>): {
  wines: number;
  average: number | null;
} {
  const per = new Map<string, number[]>();
  for (const r of rows)
    if (r.score !== null) per.set(r.wineId, [...(per.get(r.wineId) ?? []), r.score]);
  const means = [...per.values()].map((s) => s.reduce((a, b) => a + b, 0) / s.length);
  return {
    wines: means.length,
    average: means.length
      ? Math.round((means.reduce((a, b) => a + b, 0) / means.length) * 5) / 10
      : null,
  };
}

/** The best-rated wines: one entry per wine and vintage (its highest score, then the most recent), best first. */
export function topRated(entries: readonly JournalEntry[], count = 3): JournalEntry[] {
  const best = new Map<string, JournalEntry>();
  for (const e of entries) {
    if (e.score === null) continue;
    const had = best.get(e.vintageId);
    if (!had || e.score > had.score! || (e.score === had.score && e.tastedAt > had.tastedAt))
      best.set(e.vintageId, e);
  }
  return [...best.values()]
    .sort((a, b) => b.score! - a.score! || b.tastedAt.localeCompare(a.tastedAt))
    .slice(0, count);
}

export const JOURNAL_SORTS = ["recent", "best", "worst"] as const;
export type JournalSort = (typeof JOURNAL_SORTS)[number];

/**
 * Search (producer or wine name, accents and case ignored), a kind of wine, and an order. Unrated entries stay
 * in the list: by rating they come after every rated one, newest first.
 */
export function filterJournal(
  entries: readonly JournalEntry[],
  {
    query = "",
    type = null,
    sort = "recent",
  }: { query?: string; type?: WineType | null; sort?: JournalSort },
): JournalEntry[] {
  const words = normalizeText(query).split(" ").filter(Boolean);
  const hit = (e: JournalEntry) => {
    if (type && e.type !== type) return false;
    const text = normalizeText(`${e.producer} ${e.wineName}`);
    return words.every((w) => text.includes(w));
  };
  const recent = (a: JournalEntry, b: JournalEntry) =>
    b.tastedAt.localeCompare(a.tastedAt) || a.tastingId.localeCompare(b.tastingId);
  const byScore = (dir: 1 | -1) => (a: JournalEntry, b: JournalEntry) => {
    if (a.score === null || b.score === null)
      return a.score === b.score ? recent(a, b) : a.score === null ? 1 : -1;
    return dir * (b.score - a.score) || recent(a, b);
  };
  const order = sort === "best" ? byScore(1) : sort === "worst" ? byScore(-1) : recent;
  return entries.filter(hit).sort(order);
}

/** The kinds of wine present, for the filter (only ones that would show something). */
export const journalTypes = (entries: readonly JournalEntry[]): WineType[] => [
  ...new Set(entries.map((e) => e.type)),
];

/** The kind the list is narrowed to while there still is a tasting of it; otherwise none: everything shows. */
export const keptJournalType = (
  type: WineType | null,
  types: readonly WineType[],
): WineType | null => (type !== null && types.includes(type) ? type : null);

/**
 * Where an entry leads. Editable: the wine's page with the existing rating sheet open for that bottle. Otherwise,
 * while the wine's page still opens: that page (nothing to edit there). Otherwise nowhere: the tasting is kept in
 * the journal as an archived memory, never a link to a page that cannot open.
 */
export function journalEditHref(
  e: Pick<JournalEntry, "vintageId" | "bottleId" | "editable" | "wineAvailable">,
): string | null {
  if (e.editable && e.bottleId)
    return `/cellar/${e.vintageId}?rate=${encodeURIComponent(e.bottleId)}`;
  return e.wineAvailable ? `/cellar/${e.vintageId}` : null;
}

/** The wine's own page, when it still opens. */
export const journalWineHref = (e: Pick<JournalEntry, "vintageId" | "wineAvailable">) =>
  e.wineAvailable ? `/cellar/${e.vintageId}` : null;
