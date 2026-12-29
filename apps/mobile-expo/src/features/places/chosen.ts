import { slotsFor, type RackUnit, type Slot, type WineType } from "@cellr/domain";
import type { Spot } from "../../api/bottles";
import { spotKey } from "./arrivals";

/**
 * THE SPOTS CHOSEN FOR THE BOTTLES THAT ARE BEING PLACED, so that the picker shows them (spot-map.tsx, spot-list.tsx):
 * the bottle itself lies there, lit, before anything is saved. Plain TypeScript, so chosen.test.ts checks it.
 */
export interface Chosen {
  locationId: string;
  /** The wine's colour; null when it is not known (yet). */
  type: WineType | null;
  /** In the order the bottles go: the spot that was tapped first. Fewer than `of` when the place has no room for all. */
  slots: readonly Slot[];
  /** How many bottles are being placed, with the ones there is no room for: "bottle 2 of 5". */
  of: number;
}

const takenIn = (unit: RackUnit): Slot[] =>
  unit.bottles.flatMap((b) =>
    b.row !== null && b.col !== null ? [{ row: b.row, col: b.col }] : [],
  );

/**
 * What an add of `count` bottles does with the spot that was tapped: the first goes there, the others on the place's
 * next free spots. `slotsFor` is the server's own rule, so what is lit is what is filled. Fewer when the place is
 * nearly full; null when nothing was tapped, or the spot was taken meanwhile or is gone.
 */
export function chosenFrom(
  units: readonly RackUnit[],
  first: Spot | null | undefined,
  count: number,
  type: WineType | null,
): Chosen | null {
  const unit = first ? units.find((u) => u.id === first.locationId) : undefined;
  if (!first || !unit) return null;
  const of = Math.max(1, count);
  const slots = slotsFor(unit, takenIn(unit), of, { row: first.row, col: first.col });
  return slots && { locationId: unit.id, type, slots, of };
}

/**
 * Whether a spot that was chosen is no longer free in the places as they are now (taken meanwhile, or its place is
 * gone): the screen lets it go, so that nothing goes on saying that the bottle goes there.
 */
export const spotGone = (units: readonly RackUnit[], spot: Spot | null | undefined): boolean =>
  Boolean(spot) && chosenFrom(units, spot, 1, null) === null;

/** Which bottle goes on each spot of this place, from 1, by "row:col"; empty when it is another place. */
export const orderIn = (
  chosen: Chosen | null | undefined,
  unitId: string,
): ReadonlyMap<string, number> =>
  new Map(
    chosen?.locationId === unitId
      ? chosen.slots.map((slot, i) => [spotKey(slot.row, slot.col), i + 1])
      : [],
  );

/** Whether this bottle came to lie on a spot that was chosen: it was seen there already, so it need not drop in. */
export function onChosen(unit: RackUnit, bottleId: string, order: ReadonlyMap<string, number>) {
  const bottle = order.size > 0 ? unit.bottles.find((b) => b.bottleId === bottleId) : undefined;
  if (!bottle || bottle.row === null || bottle.col === null) return false;
  return order.has(spotKey(bottle.row, bottle.col));
}
