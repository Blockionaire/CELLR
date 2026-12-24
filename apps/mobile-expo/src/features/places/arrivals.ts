import type { RackUnit, WineType } from "@cellr/domain";

/**
 * What changed in a place between two readings of it, for the rack's motion (spot-map.tsx): a bottle that came into
 * the place settles into its spot, and one that left the place (taken out, or moved to another place) lifts up and
 * away from the spot it had. A bottle that only moved within the place is neither: a drag shows that itself.
 */
export interface RackChange {
  /** The spots ("row:col") a bottle came into. */
  arrived: ReadonlySet<string>;
  /** The spots a bottle left, now empty, with the kind of wine it was. */
  left: ReadonlyMap<string, WineType>;
}

export const NO_CHANGE: RackChange = { arrived: new Set(), left: new Map() };

export const spotKey = (row: number, col: number): string => `${row}:${col}`;

function spotsOf(unit: RackUnit) {
  const at = new Map<string, { key: string; type: WineType }>();
  for (const bottle of unit.bottles)
    if (bottle.row !== null && bottle.col !== null)
      at.set(bottle.bottleId, { key: spotKey(bottle.row, bottle.col), type: bottle.type });
  return at;
}

/** The change from `before` to `after`; nothing when they are two different places. */
export function rackChange(before: RackUnit, after: RackUnit): RackChange {
  if (before.id !== after.id || before === after) return NO_CHANGE;
  const was = spotsOf(before);
  const now = spotsOf(after);
  const taken = new Set([...now.values()].map((spot) => spot.key));
  const arrived = new Set<string>();
  for (const [bottleId, spot] of now) if (!was.has(bottleId)) arrived.add(spot.key);
  const left = new Map<string, WineType>();
  for (const [bottleId, spot] of was)
    if (!now.has(bottleId) && !taken.has(spot.key)) left.set(spot.key, spot.type);
  return arrived.size === 0 && left.size === 0 ? NO_CHANGE : { arrived, left };
}
