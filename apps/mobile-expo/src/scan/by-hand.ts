import type { ScanResult } from "@cellr/domain";

/**
 * FILLING IN A PHOTO THAT WAS NOT READ (no connection, a limit, a server error, no permission for the AI): the review
 * opens as it does for a label the server could not read, with every field empty and the photo still there to look at.
 * Nothing is asked of the server for it, and the photo itself was not kept there, so the bottles are added without one.
 */
const NO_PHOTO = "";

/** The answer such a photo has: nothing was read. */
export const BY_HAND: ScanResult = {
  image: { id: NO_PHOTO, blurColor: null, width: null, height: null },
  outcome: "unread",
  facts: null,
  matches: [],
  reason: null,
  labelCorners: null,
};

export const isByHand = (result: Pick<ScanResult, "image"> | null): boolean =>
  result?.image.id === NO_PHOTO;

/** The label photo that goes along with the bottles; null when the server has none of it. */
export const photoIdOf = (result: Pick<ScanResult, "image"> | null): string | null =>
  result && !isByHand(result) ? result.image.id : null;
