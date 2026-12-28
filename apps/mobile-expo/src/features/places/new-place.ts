import type {
  CreateStorage,
  RackUnit,
  SmartStorageUnitView,
  StorageConfig,
  StorageKind,
} from "@cellr/domain";
import { checkNewPlace, placeNamed, type FormProblem } from "./model";
import { createdAfterAll, type WriteResult } from "./writes";

/**
 * MAKING A PLACE, ONCE: what "Create place" does, for the screen of its own (new-screen.tsx) and for the sheet over
 * adding a bottle (new-place-sheet.tsx). A place has no idempotency key; its name is unique in the household, and that
 * is what keeps a second try from making a second place:
 * - after an attempt that may have gone through, the places are read first: one of this name is that attempt's;
 * - a refusal "you already have a place with that name" after such an attempt is read the same way.
 * Only when it can be that attempt's, though (`madeByUs`): a place that was not there before the first attempt, of the
 * kind, shelves and spots asked for, with no bottle in it. Any other place of that name (one that was there, renamed meanwhile, or made
 * by someone else) is not taken for it: the name is then taken, and nothing is sent to it.
 */
export interface PlaceDraft {
  label: string;
  kind: StorageKind;
  rows: number;
  cols: number;
}

type Named = Pick<RackUnit, "id" | "label">;

/**
 * Whether a place of the draft's name can be the one an earlier attempt made: it was not among the places read just
 * before the first attempt (`before`: their ids), it is of the kind, shelves and spots asked for, and it holds no
 * bottle.
 */
export const madeByUs = (
  unit: Pick<RackUnit, "id" | "kind" | "rows" | "cols" | "used" | "bottles">,
  draft: Pick<PlaceDraft, "kind" | "rows" | "cols">,
  before: ReadonlySet<string>,
): boolean =>
  !before.has(unit.id) &&
  unit.kind === draft.kind &&
  unit.rows === draft.rows &&
  unit.cols === draft.cols &&
  unit.used === 0 &&
  unit.bottles.length === 0;

export type NewPlaceOutcome =
  /** It is there: made now, or by the attempt before (`found`: read back, not answered by this attempt). */
  | { status: "made"; id: string; label: string; found?: true }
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
    /** The ids of the places read just before the first attempt (madeByUs). */
    before: ReadonlySet<string>;
  },
): Promise<NewPlaceOutcome> {
  const made = ({ id, label }: Named): NewPlaceOutcome => ({ status: "made", id, label });
  const found = ({ id, label }: Named): NewPlaceOutcome => ({
    status: "made",
    id,
    label,
    found: true,
  });
  const taken: NewPlaceOutcome = {
    status: "problem",
    problem: { kind: "nameTaken", name: draft.label.trim() },
  };
  let known = deps.units;
  if (deps.uncertain) {
    known = (await deps.reread()) ?? deps.units;
    const earlier = placeNamed(known, draft.label);
    if (earlier) return madeByUs(earlier, draft, deps.before) ? found(earlier) : taken;
  }
  const checked = checkNewPlace(draft, known);
  if (!checked.ok) return { status: "problem", problem: checked.problem };
  const result = await deps.create(checked.place);
  if (result.status === "done") return made(result.value);
  if (result.status === "failed" && createdAfterAll(result.error, deps.uncertain)) {
    const earlier = placeNamed((await deps.reread()) ?? [], checked.place.label);
    if (earlier) return madeByUs(earlier, draft, deps.before) ? found(earlier) : taken;
  }
  return { status: "failed" };
}

export type DesignedOutcome =
  | NewPlaceOutcome
  /**
   * The place is made, but its design was not saved (the layout write failed or had no answer). Nothing is deleted
   * to hide that: the place is a plain one with the chosen name, shelves and positions until its design is saved.
   * Trying again sends only the design, for this same place (`pending`), so a second place is never made.
   */
  | { status: "partial"; id: string; label: string; error: unknown }
  /**
   * A place of this name read back after an attempt without an answer has a design already: not this attempt's (its
   * design is only ever sent after an answered make), so it is left as it is and nothing is sent to it.
   */
  | { status: "designedAlready"; label: string };

/** Whether a place has a design: `unknown` where that cannot be read (the Smart Cellar closed, or no answer). */
export type DesignState = "none" | "designed" | "unknown";

/**
 * A place's design state in the Smart Cellar's list (`GET /smart-cellar/storage`; null where it is closed): a place
 * made plain (`POST /storage`) has no template (migration 0043: no default, on purpose), one designed has one.
 */
export function designStateIn(
  places: readonly Pick<SmartStorageUnitView, "id" | "templateId">[] | null,
  placeId: string,
): DesignState {
  const place = places?.find((p) => p.id === placeId);
  if (!place) return "unknown";
  return place.templateId === null ? "none" : "designed";
}

/**
 * MAKING A PLACE FROM A TEMPLATE, as the website's builder does: two writes, said so.
 * 1. The plain place, once (makePlace above: a unique name, read again after an attempt that may have gone through).
 * 2. Its design (`PUT /smart-cellar/storage/:id/layout`), for that place's id. The same design sent again replaces
 *    the place's design with the same one, so a retry, or a second answer to an attempt that had none, never makes
 *    anything twice and never leaves half a design: the database saves it whole in one transaction, or not at all.
 * With a place made by an earlier attempt whose design was not saved (`pending`), only step 2 is sent. A place read back
 * after an attempt without an answer (`found`) gets it only when it has no design yet (`designState`, read fresh);
 * where that cannot be read, madeByUs's checks stand alone.
 * Without a design (a type made plain, or a server that does not save designs), it is step 1 alone, as before.
 */
export async function makeDesignedPlace(
  draft: PlaceDraft,
  config: StorageConfig | null,
  deps: Parameters<typeof makePlace>[1] & {
    /** A place an earlier attempt made, whose design was not saved yet. */
    pending: Named | null;
    /** The one write (usePlaceWrite), around the layout save. */
    saveLayout: (placeId: string, config: StorageConfig) => Promise<WriteResult<unknown>>;
    /** Whether a place has a design, read fresh (`GET /smart-cellar/storage`). */
    designState: (placeId: string) => Promise<DesignState>;
  },
): Promise<DesignedOutcome> {
  let place: Named;
  if (deps.pending) place = deps.pending;
  else {
    const made = await makePlace(draft, deps);
    if (made.status !== "made" || config === null) return made;
    place = { id: made.id, label: made.label };
    if (made.found && (await deps.designState(place.id)) === "designed")
      return { status: "designedAlready", label: place.label };
  }
  if (config === null) return { status: "made", ...place };
  const saved = await deps.saveLayout(place.id, config);
  if (saved.status === "done") return { status: "made", ...place };
  if (saved.status === "failed") return { status: "partial", ...place, error: saved.error };
  // not sent (another write of this screen on its way) or dropped (the screen is gone): the place is made all the
  // same, and stays the one a retry gives its design
  return { status: "partial", ...place, error: null };
}
