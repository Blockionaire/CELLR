import type { ScanDraft } from "../../scan/store";
import type { WishValues } from "../wishlist/writes";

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
