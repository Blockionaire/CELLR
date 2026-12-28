import type { RackView } from "@cellr/domain";
import { spotNow, type Target } from "../places/fill-spot";
import type { Placement } from "./manual";

/**
 * WHERE THE BOTTLES OF AN ADD GO, as chosen so far. Kept by the add itself (add-screen.tsx), above its steps: going a
 * step back and forward again changes nothing of it.
 */
export interface WhereChoice {
  /** undefined: not chosen yet; null: not placed yet. */
  place: Placement | null | undefined;
  /** The empty spot the add was opened for, until it was looked up in the places. */
  wanted: Target | null;
}

export const startWhere = (spot: Target | null): WhereChoice => ({
  place: undefined,
  wanted: spot,
});

/** Chosen by the person: the spot it was opened for no longer counts. */
export const choose = (place: Placement | null): WhereChoice => ({ place, wanted: null });

/** Nothing chosen: the spot was taken meanwhile, a new place was made, or this is another wine. */
export const LET_GO: WhereChoice = { place: undefined, wanted: null };

/** The places are there: the spot it was opened for is chosen when it is still free, once. Otherwise the person chooses. */
export function lookUp(choice: WhereChoice, view: Pick<RackView, "units">): WhereChoice {
  const { place, wanted } = choice;
  if (!wanted) return choice;
  const now = spotNow(view, wanted);
  if (now.kind !== "free" || place !== undefined) return { place, wanted: null };
  return choose({
    locationId: wanted.unitId,
    slot: { row: wanted.row, col: wanted.col },
    label: now.unit.label,
  });
}
