/**
 * THE BOTTLES THIS PHONE JUST PUT IN A SPOT, for the movement that shows them sliding into it (the 3D view and the
 * racks, features/places/slide-model.ts). The writes note them the moment their answer is in, before any screen reads
 * the places again: an add with a place (POST /bottles), a move or a placement (PATCH /bottles/:id "move"), and a
 * bottle put back in its spot ("restore"). A swap is a drag's, which shows its own landing.
 *
 * A view of the place that is on screen when the bottle is there, or the first one opened after it, takes it: the
 * bottle slides in there once, and never again anywhere. Kept only for LANDING_FOR_MS: a place opened later than that
 * shows its bottles as they are. In memory only, bottle ids and spots, never a name: gone when the app closes and at
 * every wipe (wipe.ts).
 */

/** How long after its write a bottle still slides in when its place is opened. */
export const LANDING_FOR_MS = 120_000;

/** A spot as the places name it: "place:row:col". */
export const landingSpot = (placeId: string, row: number, col: number) =>
  `${placeId}:${row}:${col}`;

interface Landing {
  at: number;
  /** Where it was put, when the answer says it. */
  spot: string | null;
}

export function createLandings(now: () => number = () => Date.now()) {
  const kept = new Map<string, Landing>();
  const fresh = (landing: Landing) => now() - landing.at <= LANDING_FOR_MS;
  const sweep = () => {
    for (const [id, landing] of kept) if (!fresh(landing)) kept.delete(id);
  };
  return {
    /** These bottles were just put in a spot (`spot`: the first one's, when known). */
    note(bottleIds: readonly string[], spot: string | null = null) {
      sweep();
      bottleIds.forEach((id, i) => kept.set(id, { at: now(), spot: i === 0 ? spot : null }));
    },
    /** Which of these bottles came lately, taken: none of them slides in again. */
    take(bottleIds: Iterable<string>): Set<string> {
      sweep();
      const taken = new Set<string>();
      for (const id of bottleIds) if (kept.delete(id)) taken.add(id);
      return taken;
    },
    /** Whether a bottle was just put in this spot and has not slid in yet. */
    cameTo(spot: string): boolean {
      sweep();
      for (const landing of kept.values()) if (landing.spot === spot) return true;
      return false;
    },
    get size() {
      return kept.size;
    },
    /** For the next person (a cleaner). */
    clear() {
      kept.clear();
    },
  };
}

export type Landings = ReturnType<typeof createLandings>;

/** The one record of the app, apart from the views, so that the writes and the wipe do not load them. */
export const landings = createLandings();
