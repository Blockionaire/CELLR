import { purchasePriceStart, type BottleView } from "@cellr/domain";

/**
 * One more bottle of this wine and vintage, "the same again", as the old Wijnkelder app's plus did: in the place of the
 * bottle added last (its next free spot; the server leaves it unplaced when the place is full). It never carries over
 * what the person might not expect:
 * - the price only when every bottle of this vintage shares it, in the household's currency (`purchasePriceStart`, the
 *   rule the price editor starts from); bottles bought at different prices give no price;
 * - the purchase day only when the bottle added last was bought today: a bottle added now was not bought on an old day;
 * - its size, the last one's (a magnum gives a magnum); a bottle whose size the server does not say gives no "same
 *   again" at all, rather than an ordinary bottle in its stead.
 * What was kept is said on the screen when it is added (`sameAgainSaid`), with Undo.
 */
export interface SameAgain {
  locationId: string | null;
  /** The place's name, to say where it went. */
  place: string | null;
  priceCents: number | null;
  purchasedAt: string | null;
  formatMl: number;
}

export function sameAgain(
  bottles: readonly BottleView[],
  /** The household's currency; without it no price is carried over. */
  currency: string | null,
  /** Today where the person is (YYYY-MM-DD, `todayLocal`). */
  today: string,
): SameAgain | null {
  if (bottles.length === 0) return null;
  const last = bottles.reduce((a, b) => (b.addedAt > a.addedAt ? b : a));
  if (last.formatMl === undefined) return null;
  const price = currency === null ? null : purchasePriceStart(bottles, currency).cents;
  return {
    locationId: last.locationId,
    place: last.locationId === null ? null : last.locationLabel,
    priceCents: price,
    purchasedAt: last.purchasedAt === today ? today : null,
    formatMl: last.formatMl,
  };
}

/**
 * What the screen says once it is added: where it went (or that its place was full, or that it has no place, as the
 * one before it), its size when it is not an ordinary bottle, and the price and day it got.
 */
export function sameAgainSaid(
  again: SameAgain,
  answer: { placed: number; unplaced: number; placeLabel: string | null },
): {
  where: "place" | "full" | "none";
  place: string | null;
  /** In centilitres, said only when it is not 75 cl. */
  sizeCl: number | null;
  price: boolean;
  today: boolean;
} {
  const where =
    again.locationId === null
      ? "none"
      : answer.placed > 0
        ? "place"
        : answer.unplaced > 0
          ? "full"
          : "none";
  return {
    where,
    place: answer.placeLabel ?? again.place,
    sizeCl: again.formatMl === 750 ? null : again.formatMl / 10,
    price: again.priceCents !== null,
    today: again.purchasedAt !== null,
  };
}
