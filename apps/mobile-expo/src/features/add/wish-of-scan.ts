import type { WishlistItem } from "@cellr/domain";
import type { ScanDraft } from "../../scan/store";
import type { WishAdded, WishValues } from "../wishlist/writes";

/**
 * What a scan says of a wish: its vintage, and nothing else (as the web sends it). A vintage that is not there, or that is
 * being typed and is none yet, is any vintage; so is a wine without one. The label's year is never sent in its place.
 */
export const wishOf = (draft: Pick<ScanDraft, "year">, vintageReady: boolean): WishValues => ({
  year: vintageReady ? draft.year : null,
  note: null,
  maxPriceCents: null,
});

/**
 * Only for a scan whose bottles were not sent yet: one that may be in the cellar already is settled first, and the scan is
 * kept for that (scan/flow.ts, `uncertain`).
 */
export const mayWish = (draft: Pick<ScanDraft, "attempts" | "saved" | "result">): boolean =>
  draft.result !== null && draft.saved === null && draft.attempts === 0;

/**
 * WHERE A SCANNED WINE'S WISH STANDS, kept apart from the screen so that the tests drive it: what was asked for, what
 * the list already had, and what is on it now.
 */
export interface WishStand {
  /** The wine and vintage last asked for: what the list said about them is not said about another. */
  asked: { choice: ScanDraft["choice"]; year: number | null } | null;
  earlier: { wish: WishlistItem; exact: boolean } | null;
  wished: { wish: WishlistItem; mine: boolean } | null;
}

export const NO_WISH: WishStand = { asked: null, earlier: null, wished: null };

export const asking = (draft: Pick<ScanDraft, "choice" | "year">, ready: boolean): WishStand => ({
  ...NO_WISH,
  asked: { choice: draft.choice, year: wishOf(draft, ready).year },
});

export const answered = (stand: WishStand, result: WishAdded): WishStand =>
  result.kind === "earlier"
    ? { ...stand, earlier: { wish: result.wish, exact: result.exact } }
    : { ...stand, earlier: null, wished: { wish: result.wish, mine: result.mine } };

/** Whether the last answer is about what stands in the review now: not once another wine or vintage does. */
export const stillAsked = (
  { asked }: WishStand,
  draft: Pick<ScanDraft, "choice" | "year">,
  ready: boolean,
): boolean =>
  asked !== null && asked.choice === draft.choice && asked.year === wishOf(draft, ready).year;

/** The review is out of sight only while the wish is what is shown: taken off again, it is back as it was left. */
export const showsReview = ({ wished }: WishStand): boolean => wished === null;

/** Only a wish this scan put there is taken off again: another member may have made the very same one. */
export const canUndo = ({ wished }: WishStand): boolean => wished?.mine === true;
