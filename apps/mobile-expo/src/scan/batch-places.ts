import { nextFreeSlots, type PlacedBottle, type RackUnit, type Slot } from "@cellr/domain";

/**
 * A PLACE FOR EVERY BOTTLE OF A BATCH SCAN (scan/batch.ts): what the person chose for a photo's bottles, and the spots
 * the app plans for them. Plain TypeScript over the household's places (`GET /racks`), so that the screen shows
 * exactly what `save` sends, and every rule is unit-tested (batch-places.test.ts). No AI: the domain's own spot rule
 * (`nextFreeSlots`, packages/domain/src/placement.ts), which is also the server's for the bottles after the first.
 *
 * - Each photo is one add (one key) of 1 to 36 bottles. Its first bottle goes on the spot planned for it (sent as
 *   `slot`); the server puts the others on the place's next free spots, top-left first (`slotsFor`). The plan works
 *   those out the same way, in the order `save` sends the adds, so it never plans one spot twice.
 * - The app proposes ("auto"): the place the same wine already goes to in this batch, next to it, when it has room;
 *   otherwise the first place, in the household's order, with room for all of the photo's bottles. Never more
 *   bottles than a place has free spots: a photo no place has room for gets no proposal, and the person chooses.
 * - The person may choose a place ("unit": its next free spots), an exact spot ("spot"), or no place ("none").
 *   A spot that is taken (in the cellar, or planned for another photo) is a clash: that photo waits until another
 *   spot is chosen. So does one whose place, or spot, somebody deleted or cut off meanwhile (`gone`, `placesLeft`).
 * - Photos with an exact spot are sent first, so that the others' bottles cannot take that spot before them.
 */

export type PlaceChoice =
  /** The app proposes a place and spot (the default). */
  | { kind: "auto" }
  /** No place: the bottles go in without a spot. */
  | { kind: "none" }
  /** This place, on its next free spots. */
  | { kind: "unit"; locationId: string; label: string }
  /** This exact spot for the first bottle; the others on the place's next free spots. */
  | { kind: "spot"; locationId: string; label: string; row: number; col: number };

export const AUTO_PLACE: PlaceChoice = { kind: "auto" };

/** What the plan says for one photo. */
export type PlannedPlace =
  | {
      kind: "none";
      /** chosen: the person said no place; noRoom: no place has room for all its bottles; noPlaces: none exists. */
      reason: "chosen" | "noRoom" | "noPlaces";
    }
  | {
      kind: "placed";
      locationId: string;
      label: string;
      /** The spots its bottles take, the first one first. Fewer than its bottles when the place is (nearly) full. */
      slots: Slot[];
      /** Its bottles that get no spot (the place is full). */
      unplaced: number;
      /** The app proposed it (the person did not choose). */
      proposed: boolean;
    }
  /** The spot chosen is taken: in the cellar (`by` null) or planned for photo `by`. Not sent until changed. */
  | {
      kind: "clash";
      locationId: string;
      label: string;
      row: number;
      col: number;
      by: number | null;
    }
  /** The place chosen no longer exists; with `slot`, only that spot of it (it was made smaller). Not sent until changed. */
  | { kind: "gone"; label: string; slot?: Slot };

/**
 * What the server refused as no longer there: a whole place (`slot` null), or a spot the places read at `readAt` still
 * showed. Remembered, so that places read before that do not bring it back.
 */
export type LostPlace =
  { locationId: string; slot: null } | { locationId: string; slot: Slot; readAt: number };

/** A place as the plan sees it: `lost` are spots the server refused, although the place as read still shows them. */
export type PlanUnit = RackUnit & { lost?: readonly Slot[] };

/**
 * The places without what the server said is gone. A deleted place never comes back (its id is not used again). A lost
 * spot can: the place may be made larger again. So it counts only for the very read that showed it (`readAt`: which
 * read of the places `units` is, null for one made after every refusal), never for a later one, whatever that says.
 */
export function placesLeft(
  units: readonly RackUnit[],
  lost: readonly LostPlace[] = [],
  readAt: number | null = 0,
): readonly PlanUnit[] {
  if (lost.length === 0) return units;
  return units
    .filter((u) => !lost.some((l) => l.slot === null && l.locationId === u.id))
    .map((u) => {
      const spots = lost.flatMap((l) =>
        l.slot && l.locationId === u.id && l.readAt === readAt ? [l.slot] : [],
      );
      return spots.length > 0 ? { ...u, lost: spots } : u;
    });
}

/** Whether the place has this spot. One further down and to the right of a lost spot is lost with it. */
export const hasSpot = (unit: PlanUnit, at: Slot): boolean =>
  at.row >= 1 &&
  at.col >= 1 &&
  at.row <= unit.rows &&
  at.col <= unit.cols &&
  !unit.lost?.some((l) => at.row >= l.row && at.col >= l.col);

/** What the plan needs of a photo. */
export interface PlanItem {
  key: string;
  n: number;
  quantity: number;
  /** Which wine and vintage it is (scan/batch.ts `wineKeyOf`), for keeping the same wine together. */
  wine: string | null;
  place: PlaceChoice;
  /**
   * Added already (or perhaps): its `place` is the spot it was sent with. That spot is held for it, whether or not the
   * places read since show its bottle there, and the same wine goes next to it; it is never a clash.
   */
  fixed?: boolean;
}

/** What `save` sends for a photo: where its bottles go, or "hold" (a clash, a place gone: not sent yet). */
export type SavePlace = { locationId: string | null; slot: Slot | null } | "hold";

export function savePlaceOf(planned: PlannedPlace): SavePlace {
  if (planned.kind === "clash" || planned.kind === "gone") return "hold";
  if (planned.kind === "none") return { locationId: null, slot: null };
  return { locationId: planned.locationId, slot: planned.slots[0] ?? null };
}

const spotKey = (s: Slot) => `${s.row}:${s.col}`;

/** Reading order: shelf by shelf, from the left. */
const before = (a: Slot, b: Slot) => a.row < b.row || (a.row === b.row && a.col < b.col);

/** The order `save` sends the photos in: exact spots first, then the rest; photo order within each. */
export function sendOrder<T extends { n: number; place: PlaceChoice }>(items: readonly T[]): T[] {
  const sorted = [...items].sort((a, b) => a.n - b.n);
  return [
    ...sorted.filter((i) => i.place.kind === "spot"),
    ...sorted.filter((i) => i.place.kind !== "spot"),
  ];
}

/**
 * The plan: for every photo, where its bottles go. `units` is `GET /racks` as the screen has it (the spots taken in
 * the cellar); the photos are those still to be added, in photo order.
 */
export function planPlaces(
  items: readonly PlanItem[],
  units: readonly PlanUnit[],
): Map<string, PlannedPlace> {
  const plan = new Map<string, PlannedPlace>();
  /** Spots taken, per place: in the cellar, and planned so far (with the photo they are planned for). */
  const taken = new Map<string, Map<string, number | null>>();
  for (const unit of units) {
    const spots = new Map<string, number | null>();
    for (const b of unit.bottles)
      if (b.row !== null && b.col !== null) spots.set(spotKey({ row: b.row, col: b.col }), null);
    // a lost spot is never planned: it counts as not free
    if (unit.lost)
      for (const s of nextFreeSlots(unit, [], unit.rows * unit.cols))
        if (!hasSpot(unit, s)) spots.set(spotKey(s), null);
    taken.set(unit.id, spots);
  }
  const occupied = (unit: RackUnit): Slot[] =>
    [...(taken.get(unit.id)?.keys() ?? [])].map((k) => {
      const [row, col] = k.split(":").map(Number);
      return { row: row!, col: col! };
    });
  const freeIn = (unit: RackUnit) => unit.rows * unit.cols - (taken.get(unit.id)?.size ?? 0);
  /** Where each wine goes in this batch so far: its place and its last spot there. */
  const wines = new Map<string, { unit: RackUnit; last: Slot }>();

  /** The first spot for a photo in `unit`: next to the same wine when it is there, else the first free one. */
  const firstSpot = (unit: RackUnit, wine: string | null): Slot | null => {
    const free = nextFreeSlots(unit, occupied(unit), unit.rows * unit.cols);
    if (free.length === 0) return null;
    const near = wine ? wines.get(wine) : undefined;
    if (near && near.unit.id === unit.id) return free.find((s) => before(near.last, s)) ?? free[0]!;
    return free[0]!;
  };

  /** Plans `quantity` bottles in `unit`, the first on `first`; the others as the server will put them. */
  const put = (item: PlanItem, unit: RackUnit, first: Slot | null, proposed: boolean) => {
    const spots = taken.get(unit.id)!;
    const slots: Slot[] = [];
    if (first) {
      slots.push(first);
      // the server's rule for the others: the next free spots, top-left first, around the first
      slots.push(...nextFreeSlots(unit, [...occupied(unit), first], item.quantity - 1));
    }
    for (const s of slots) spots.set(spotKey(s), item.n);
    if (item.wine && slots.length > 0) wines.set(item.wine, { unit, last: slots.at(-1)! });
    plan.set(item.key, {
      kind: "placed",
      locationId: unit.id,
      label: unit.label,
      slots,
      unplaced: item.quantity - slots.length,
      proposed,
    });
  };

  for (const item of sendOrder(items)) {
    const choice = item.place;
    if (choice.kind === "none") {
      plan.set(item.key, { kind: "none", reason: "chosen" });
      continue;
    }
    if (choice.kind === "spot" || choice.kind === "unit") {
      const unit = units.find((u) => u.id === choice.locationId);
      if (!unit) {
        plan.set(item.key, { kind: "gone", label: choice.label });
        continue;
      }
      if (choice.kind === "spot" && item.fixed) {
        const at = { row: choice.row, col: choice.col };
        taken.get(unit.id)!.set(spotKey(at), item.n);
        if (item.wine) wines.set(item.wine, { unit, last: at });
        plan.set(item.key, {
          kind: "placed",
          locationId: unit.id,
          label: unit.label,
          slots: [at],
          unplaced: 0,
          proposed: false,
        });
        continue;
      }
      if (choice.kind === "spot") {
        const at = { row: choice.row, col: choice.col };
        if (!hasSpot(unit, at)) {
          plan.set(item.key, { kind: "gone", label: unit.label, slot: at });
          continue;
        }
        const by = taken.get(unit.id)!.get(spotKey(at));
        if (by !== undefined) {
          plan.set(item.key, {
            kind: "clash",
            locationId: unit.id,
            label: unit.label,
            row: at.row,
            col: at.col,
            by,
          });
          continue;
        }
        put(item, unit, at, false);
        continue;
      }
      put(item, unit, firstSpot(unit, item.wine), false);
      continue;
    }
    // auto: the same wine's place when it has room, else the first place with room for all of them
    if (units.length === 0) {
      plan.set(item.key, { kind: "none", reason: "noPlaces" });
      continue;
    }
    const near = item.wine ? wines.get(item.wine)?.unit : undefined;
    const candidates = [...(near ? [near] : []), ...units];
    const unit = candidates.find((u) => freeIn(u) >= item.quantity);
    if (!unit) {
      plan.set(item.key, { kind: "none", reason: "noRoom" });
      continue;
    }
    put(item, unit, firstSpot(unit, item.wine), true);
  }
  return plan;
}

/**
 * The places as the picker of photo `key` should show them: the spots planned for the other photos are taken
 * (named `labelOf(n)`, "Photo 2"), so the person never picks a spot twice. A lost spot (`placesLeft`) is not free either
 * (named `lostLabel`). The cellar's own bottles stay as they are.
 */
export function unitsForPicking(
  units: readonly PlanUnit[],
  plan: ReadonlyMap<string, PlannedPlace>,
  items: readonly PlanItem[],
  key: string,
  labelOf: (n: number) => string,
  lostLabel = "",
): RackUnit[] {
  const extra = new Map<string, PlacedBottle[]>();
  const filled = (id: string, label: string, s: Slot): PlacedBottle => ({
    bottleId: id,
    vintageId: id,
    producer: label,
    wineName: "",
    type: "red",
    year: null,
    region: null,
    countryCode: null,
    row: s.row,
    col: s.col,
    image: null,
  });
  for (const unit of units) {
    if (!unit.lost) continue;
    const taken = unit.bottles.flatMap((b) =>
      b.row !== null && b.col !== null ? [{ row: b.row, col: b.col }] : [],
    );
    extra.set(
      unit.id,
      nextFreeSlots(unit, taken, unit.rows * unit.cols)
        .filter((s) => !hasSpot(unit, s))
        .map((s) => filled(`lost:${spotKey(s)}`, lostLabel, s)),
    );
  }
  for (const item of items) {
    const planned = plan.get(item.key);
    if (item.key === key || planned?.kind !== "placed") continue;
    const unit = units.find((u) => u.id === planned.locationId);
    const list = extra.get(planned.locationId) ?? [];
    planned.slots.forEach((s, i) => {
      // a spot the places already show taken (a photo added, its bottle there) is not counted twice
      if (
        unit?.bottles.some((b) => b.row === s.row && b.col === s.col) ||
        list.some((b) => b.row === s.row && b.col === s.col)
      )
        return;
      list.push(filled(`planned:${item.key}:${i}`, labelOf(item.n), s));
    });
    extra.set(planned.locationId, list);
  }
  return units.map((u) => {
    const more = extra.get(u.id) ?? [];
    return more.length === 0
      ? u
      : {
          ...u,
          bottles: [...u.bottles, ...more],
          used: u.used + more.length,
          free: Math.max(0, u.free - more.length),
        };
  });
}
