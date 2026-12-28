import type { VintageDetail } from "./cellar";
import type { BottleExtrasView, VintageInsightView } from "./insights";

/**
 * THE PAGES OF MANY WINES IN ONE ANSWER (`GET /api/v1/cellar/pages?ids=…`): for each wine what its three own routes
 * answer (`/cellar/:id`, `/cellar/:id/insight` and `/cellar/:id/extras`), as stored. The iPhone app keeps the cellar
 * with it for when there is no internet. It only reads: it never asks the AI and never writes.
 */

/** How many wines are answered at once; what is asked beyond that is named in `more`. */
export const CELLAR_PAGES_MAX = 50;

/**
 * How large the pages of one answer may be together, in bytes (UTF-8). Wines that do not fit any more are named in
 * `more`. The first one always comes, whatever its size, so asking for `more` always gets further.
 */
export const CELLAR_PAGES_MAX_BYTES = 1_000_000;

/** One wine: exactly what its own three routes answer. */
export interface CellarPage {
  page: VintageDetail;
  insight: VintageInsightView;
  extras: { ready: boolean; items: BottleExtrasView[] };
}

export interface CellarPages {
  /**
   * Whose pages these are: the household that was active when they were read. A client that keeps them for one household
   * holds this against the one it asked for: another one can become active while the question is on its way.
   */
  householdId: string;
  /** In the order they were asked for. */
  items: CellarPage[];
  /**
   * Asked for and not there for this person: gone, never theirs, or not an id at all. It never says which: each is
   * what the wine's own page calls not found.
   */
  missing: string[];
  /** Asked for and left out of this answer only because it was full: ask for these again, in this order. */
  more: string[];
}

/**
 * The ids in `ids=a,b,c`: each once, in the order asked, in small letters as the server writes an id. Empty parts are
 * dropped. What is not an id is kept: it is answered as `missing`.
 */
export const cellarPageIds = (ids: string): string[] => [
  ...new Set(
    ids
      .split(",")
      .map((id) => id.trim().toLowerCase())
      .filter((id) => id !== ""),
  ),
];
