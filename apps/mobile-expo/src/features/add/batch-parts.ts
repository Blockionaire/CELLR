import type { BatchItem } from "../../scan/batch";

/**
 * A LONG LIST IN PARTS: a batch of 150 photos is shown twenty at a time, one part open, each other part one line that says
 * what is in it. So a phone never draws, nor keeps the pictures of, more than one part. A short list stays in one piece.
 */
export const PART = 20;
/** Up to so many photos are shown in one piece: a second part of a few would be more to tap than to scroll. */
export const IN_ONE_PIECE = 30;

export type Part = readonly BatchItem[];

export function partsOf(items: readonly BatchItem[]): Part[] {
  if (items.length <= IN_ONE_PIECE) return [items];
  const parts: Part[] = [];
  for (let from = 0; from < items.length; from += PART) parts.push(items.slice(from, from + PART));
  return parts;
}

/** The part this photo is in; 0 when it is in none. */
export const partOf = (parts: readonly Part[], key: string | undefined): number =>
  Math.max(
    0,
    parts.findIndex((part) => part.some((item) => item.key === key)),
  );
