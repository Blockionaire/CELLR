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

/**
 * The change from `before` to `after`; nothing when they are two different places. `dropped`: whether a bottle that
 * came in was just let go there by a drag, which shows its own landing (asked once per bottle that came in).
 */
export function rackChange(
  before: RackUnit,
  after: RackUnit,
  dropped: (bottleId: string) => boolean = () => false,
): RackChange {
  if (before.id !== after.id || before === after) return NO_CHANGE;
  const was = spotsOf(before);
  const now = spotsOf(after);
  const taken = new Set([...now.values()].map((spot) => spot.key));
  const arrived = new Set<string>();
  for (const [bottleId, spot] of now)
    if (!was.has(bottleId) && !dropped(bottleId)) arrived.add(spot.key);
  const left = new Map<string, WineType>();
  for (const [bottleId, spot] of was)
    if (!now.has(bottleId) && !taken.has(spot.key)) left.set(spot.key, spot.type);
  return arrived.size === 0 && left.size === 0 ? NO_CHANGE : { arrived, left };
}

/** The change, with the spots of the bottles this phone just put in the place that it does not show yet. */
function withLanded(
  what: RackChange,
  unit: RackUnit,
  landed: (bottleIds: string[]) => ReadonlySet<string>,
  dropped: (bottleId: string) => boolean,
): RackChange {
  const came = landed(unit.bottles.map((b) => b.bottleId));
  if (came.size === 0) return what;
  const arrived = new Set(what.arrived);
  for (const b of unit.bottles)
    if (came.has(b.bottleId) && b.row !== null && b.col !== null && !dropped(b.bottleId))
      arrived.add(spotKey(b.row, b.col));
  return arrived.size === what.arrived.size ? what : { arrived, left: what.left };
}

/** At most this many spots move at once; a larger change (a whole import arriving) only ticks. */
export const MOST_MOVING = 24;

/** What a map shows of one reading: `what` moves (marked with `turn`), and whether the hand feels it. */
export interface RackMoment {
  turn: number;
  what: RackChange;
  tick: boolean;
}

export const QUIET: RackMoment = { turn: 0, what: NO_CHANGE, tick: false };

/**
 * One map's memory of its place, reading by reading (spot-map.tsx). Each reading replaces the last one's marks, so a
 * spot moves once for the change that marked it and never again for a later one; a map that is not on screen (under
 * another screen, in another tab) moves and ticks for nothing, though it keeps up with the place; and a bottle a drag
 * let go is the drag's to show, however quickly or slowly its glide ends. The map reads it as a store
 * (`subscribe`, `current`): its layout effect feeds each reading in, and `forget` ends the marks once they moved.
 */
export class RackMotion {
  private turn = 0;
  private moment: RackMoment = QUIET;
  private readonly listeners = new Set<() => void>();

  constructor(private was: RackUnit) {}

  /**
   * `landed`: which of the place's bottles this phone just put in a spot (api/landings.ts), taken as they are asked for:
   * asked only while the map is on screen, so a bottle put here while it was away settles in when it is shown again.
   */
  read(
    unit: RackUnit,
    {
      shown,
      dropped,
      landed = () => new Set(),
    }: {
      shown: boolean;
      dropped: (bottleId: string) => boolean;
      landed?: (bottleIds: string[]) => ReadonlySet<string>;
    },
  ): RackMoment {
    const was = this.was;
    this.was = unit;
    const next = this.next(was, unit, shown, dropped, landed);
    this.set(next);
    return next;
  }

  private next(
    was: RackUnit,
    unit: RackUnit,
    shown: boolean,
    dropped: (bottleId: string) => boolean,
    landed: (bottleIds: string[]) => ReadonlySet<string>,
  ): RackMoment {
    if (!shown) return QUIET;
    // a drag's "this one is mine" is asked once per bottle and reading (asking ends it), however often it is needed
    const asked = new Map<string, boolean>();
    const once = (bottleId: string) => {
      if (!asked.has(bottleId)) asked.set(bottleId, dropped(bottleId));
      return asked.get(bottleId) ?? false;
    };
    const what = withLanded(rackChange(was, unit, once), unit, landed, once);
    if (what === NO_CHANGE) return QUIET;
    const tick = what.arrived.size > 0;
    if (what.arrived.size + what.left.size > MOST_MOVING) return { ...QUIET, tick };
    this.turn += 1;
    return { turn: this.turn, what, tick };
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** What the map shows now: the marks of the last reading that moved something, until the next reading or `forget`. */
  readonly current = (): RackMoment => this.moment;

  /** The motion is over: no spot is marked any more. */
  readonly forget = () => this.set(QUIET);

  private set(next: RackMoment) {
    if (this.moment.what === NO_CHANGE && next.what === NO_CHANGE) return;
    this.moment = next;
    for (const listener of this.listeners) listener();
  }
}
