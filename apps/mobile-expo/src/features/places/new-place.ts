import type { CreateStorage, RackUnit, StorageKind } from "@cellr/domain";
import { checkNewPlace, placeNamed, type FormProblem } from "./model";
import { createdAfterAll, type WriteResult } from "./writes";

/**
 * MAKING A PLACE, ONCE: what "Create place" does, for the screen of its own (new-screen.tsx) and for the sheet over
 * adding a bottle (new-place-sheet.tsx). A place has no idempotency key; its name is unique in the household, and that
 * is what keeps a second try from making a second place:
 * - after an attempt that may have gone through, the places are read first: one of this name is that attempt's;
 * - a refusal "you already have a place with that name" after such an attempt is read the same way.
 */
export interface PlaceDraft {
  label: string;
  kind: StorageKind;
  rows: number;
  cols: number;
}

type Named = Pick<RackUnit, "id" | "label">;

export type NewPlaceOutcome =
  /** It is there: made now, or by the attempt before. */
  | { status: "made"; id: string; label: string }
  /** Something in the form has to change first; nothing was sent. */
  | { status: "problem"; problem: FormProblem }
  /** Not made, or not known: the write's own state says what to show. */
  | { status: "failed" };

export async function makePlace(
  draft: PlaceDraft,
  deps: {
    /** The household's places as they are known. */
    units: readonly RackUnit[];
    /** An attempt before this one may have gone through. */
    uncertain: boolean;
    /** The places, read again; null when they could not be. */
    reread: () => Promise<readonly RackUnit[] | null>;
    /** The one write (usePlaceWrite), around `POST /storage`. */
    create: (place: CreateStorage) => Promise<WriteResult<Named>>;
  },
): Promise<NewPlaceOutcome> {
  const made = ({ id, label }: Named): NewPlaceOutcome => ({ status: "made", id, label });
  let known = deps.units;
  if (deps.uncertain) {
    known = (await deps.reread()) ?? deps.units;
    const earlier = placeNamed(known, draft.label);
    if (earlier) return made(earlier);
  }
  const checked = checkNewPlace(draft, known);
  if (!checked.ok) return { status: "problem", problem: checked.problem };
  const result = await deps.create(checked.place);
  if (result.status === "done") return made(result.value);
  if (result.status === "failed" && createdAfterAll(result.error, deps.uncertain)) {
    const earlier = placeNamed((await deps.reread()) ?? [], checked.place.label);
    if (earlier) return made(earlier);
  }
  return { status: "failed" };
}
