import type { VintageDetail, WineSummary, WishlistItem } from "@cellr/domain";
import { wineOfWish } from "../wishlist/writes";
import { EMPTY_DETAILS, type DetailsText } from "./details";

/**
 * WHERE AN ADD BY HAND BEGINS: with nothing chosen, with a wish's wine ("Bought it"), or with the wine and vintage of
 * a wine's page ("Add more"). Only the wine and its vintage are filled in: how many, what was paid, when and where are
 * this purchase's own, never copied from the bottles already there.
 */
export interface AddStart {
  /** The wine that is chosen already; null: the person chooses it. */
  wine: WineSummary | null;
  details: DetailsText;
}

export const EMPTY_START: AddStart = { wine: null, details: EMPTY_DETAILS };

/** A wish: its wine, and its vintage when it names one (a wish for any vintage leaves the year open). */
export const startFromWish = (wish: WishlistItem): AddStart => ({
  wine: wineOfWish(wish),
  details: wish.year === null ? EMPTY_DETAILS : { ...EMPTY_DETAILS, year: String(wish.year) },
});

/** A wine's page: that wine and exactly that vintage; a page without a year is the non-vintage wine's. */
export const startFromVintage = ({ wine, year }: VintageDetail): AddStart => ({
  wine: {
    id: wine.id,
    producer: wine.producer,
    name: wine.name,
    type: wine.type,
    countryCode: wine.countryCode,
    region: wine.region,
  },
  details: {
    ...EMPTY_DETAILS,
    ...(year === null ? { nv: true } : { year: String(year) }),
  },
});
