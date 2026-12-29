import type { VintageDetail, WineSummary, WishlistItem } from "@cellr/domain";
import { wineOfWish } from "../wishlist/writes";
import type { Target } from "../places/fill-spot";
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

/** What the add was opened from, looked up in the answers the phone still holds. */
export type AddOrigin =
  | { kind: "plain" }
  | { kind: "wish"; wish: WishlistItem }
  | { kind: "wine"; detail: VintageDetail }
  /**
   * Opened for a wine the phone no longer holds for this person and household (the household changed, the answer was
   * let go). It says so: an empty add would look as if the wine had been filled in, or put it in the wrong cellar.
   */
  | { kind: "gone" };

export function originOfAdd(
  params: { wish?: string | undefined; vintage?: string | undefined },
  held: {
    wish(id: string): WishlistItem | undefined;
    vintage(id: string): VintageDetail | undefined;
  },
): AddOrigin {
  if (params.wish) {
    const wish = held.wish(params.wish);
    return wish ? { kind: "wish", wish } : { kind: "gone" };
  }
  if (params.vintage) {
    const detail = held.vintage(params.vintage);
    return detail ? { kind: "wine", detail } : { kind: "gone" };
  }
  return { kind: "plain" };
}

export const startOf = (origin: AddOrigin): AddStart =>
  origin.kind === "wish"
    ? startFromWish(origin.wish)
    : origin.kind === "wine"
      ? startFromVintage(origin.detail)
      : EMPTY_START;

/**
 * "/add?name=…": what was searched for where nothing was found (the cellar's list, an empty spot's sheet), so that it is
 * looked up at once and is the new wine's name if CELLR does not have it either. As long as a wine's name may be.
 */
export const nameOfAdd = (params: { name?: string | undefined }): string =>
  (params.name ?? "").trim().slice(0, 160).trim();

/**
 * "/add?place=…&row=2&col=3": the empty spot this add was opened for (places/fill-spot-sheet.tsx), as the website's
 * add-spot.ts reads it. Anything else is no spot. Whether it is one of this household's, inside its place and still
 * free is looked up in the places when the spot is about to be chosen (add-screen.tsx), and by the server at the save.
 */
export function spotOfAdd(params: {
  place?: string | undefined;
  row?: string | undefined;
  col?: string | undefined;
}): Target | null {
  const number = (text: string | undefined) =>
    /^[1-9]\d?$/.test(text ?? "") ? Number(text) : null;
  const row = number(params.row);
  const col = number(params.col);
  return params.place && row !== null && col !== null ? { unitId: params.place, row, col } : null;
}
