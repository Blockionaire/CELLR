import type { RackView } from "@cellr/domain";
import { arrived, placeOf, type Step } from "./move-many";

/** Bottles the move screen moved for a page that asked for it: what that page says, and takes back with its Undo. */
export interface MovedNote {
  steps: readonly Step[];
  /** The place they went to; null: off their spots. */
  place: string | null;
  /** Its answer was lost, and the places said later that it moved after all. */
  late?: boolean;
}

/** A move whose answer was lost: the bottle may be in its new place, or get there still. */
export interface OpenMove {
  step: Step;
  place: string | null;
}

const NONE: readonly MovedNote[] = [];
const NONE_OPEN: readonly OpenMove[] = [];

/** When the places are read again for a move whose answer was lost, one after the other; after these, not by itself. */
export const LOOK_AGAIN_MS = [2_000, 5_000, 10_000, 20_000] as const;

const pageKey = (scope: string, vintageId: string) => `${scope}:${vintageId}`;

/** How many went to each place (null: off their spots), over several notes, in the order they went. */
export function countByPlace(
  notes: readonly MovedNote[],
): { place: string | null; count: number }[] {
  const counts = new Map<string | null, number>();
  for (const { place, steps } of notes) counts.set(place, (counts.get(place) ?? 0) + steps.length);
  return [...counts].map(([place, count]) => ({ place, count }));
}

/**
 * What was moved for each wine's page, until that page is on the screen again and says it, with Undo
 * (features/cellar/many-bottles.tsx). The page listens, since moves that were still on their way when the person went
 * back come in later. Kept for the person and household it was moved for (`scope`: PlacesScope.key, the same as
 * CellarContext.scope) and the wine (vintage id), so that no other household's page ever says it. In memory: gone when
 * the app closes and at sign-out (wipe.ts).
 *
 * A move whose answer was lost is kept with them (`opened`), so that it is still followed once the move screen is gone:
 * by that screen while it is up, and by the page after it (`lookAgain`).
 */
export class MovedNotes {
  private notes = new Map<string, readonly MovedNote[]>();
  private readonly pages = new Map<string, (notes: readonly MovedNote[]) => void>();
  private open = new Map<string, readonly OpenMove[]>();
  private readonly watchers = new Map<string, (open: readonly OpenMove[]) => void>();

  add(scope: string, vintageId: string, note: MovedNote): void {
    if (note.steps.length === 0) return;
    const key = pageKey(scope, vintageId);
    this.notes.set(key, [...(this.notes.get(key) ?? NONE), note]);
    this.tell(key);
  }

  /** What still waits for this page. */
  of(scope: string, vintageId: string): readonly MovedNote[] {
    return this.notes.get(pageKey(scope, vintageId)) ?? NONE;
  }

  /** The answer for this one was lost. A bottle has one open move at most: its last. */
  opened(scope: string, vintageId: string, move: OpenMove): void {
    const key = pageKey(scope, vintageId);
    const others = this.openOf(scope, vintageId).filter(
      (m) => m.step.bottleId !== move.step.bottleId,
    );
    this.setOpen(key, [...others, move]);
  }

  openOf(scope: string, vintageId: string): readonly OpenMove[] {
    return this.open.get(pageKey(scope, vintageId)) ?? NONE_OPEN;
  }

  /** These are sent somewhere once more: what an earlier try came to is not looked for any longer. */
  movedAgain(scope: string, vintageId: string, bottleIds: readonly string[]): void {
    for (const { step } of this.openOf(scope, vintageId))
      if (bottleIds.includes(step.bottleId)) this.settled(scope, vintageId, step, false);
  }

  /** What became of an open move is known. Moved after all: the page is told, once, however often it is found out. */
  settled(scope: string, vintageId: string, step: Step, moved: boolean): void {
    const open = this.openOf(scope, vintageId);
    const move = open.find((m) => m.step === step);
    if (!move) return;
    this.setOpen(
      pageKey(scope, vintageId),
      open.filter((m) => m !== move),
    );
    if (moved) this.add(scope, vintageId, { steps: [step], place: move.place, late: true });
  }

  clear(): void {
    this.notes = new Map();
    this.open = new Map();
  }

  /**
   * A page that is on the screen: hears at once what waits for it, and what comes in later. Each is said once.
   * `onOpen`: the moves whose answer was lost, now and at every change.
   */
  hear(
    scope: string,
    vintageId: string,
    page: (notes: readonly MovedNote[]) => void,
    onOpen?: (open: readonly OpenMove[]) => void,
  ): () => void {
    const key = pageKey(scope, vintageId);
    this.pages.set(key, page);
    if (onOpen) {
      this.watchers.set(key, onOpen);
      onOpen(this.openOf(scope, vintageId));
    }
    this.tell(key);
    return () => {
      if (this.pages.get(key) === page) this.pages.delete(key);
      if (onOpen && this.watchers.get(key) === onOpen) this.watchers.delete(key);
    };
  }

  private setOpen(key: string, open: readonly OpenMove[]) {
    if (open.length > 0) this.open.set(key, open);
    else this.open.delete(key);
    this.watchers.get(key)?.(open);
  }

  private tell(key: string) {
    const page = this.pages.get(key);
    const notes = this.notes.get(key);
    if (!page || !notes) return;
    this.notes.delete(key);
    page(notes);
  }
}

export const movedNotes = new MovedNotes();

/**
 * What these places say of the wine's open moves: one that lies where it was going has moved, and one that is no longer
 * in the cellar is nothing to follow. How many are still open.
 */
export function settleOpen(
  notes: MovedNotes,
  scope: string,
  vintageId: string,
  view: RackView,
): number {
  for (const { step } of notes.openOf(scope, vintageId)) {
    if (arrived(view, step)) notes.settled(scope, vintageId, step, true);
    else if (placeOf(view, step.bottleId) === null) notes.settled(scope, vintageId, step, false);
  }
  return notes.openOf(scope, vintageId).length;
}

/** Looks again after each of LOOK_AGAIN_MS, until `look` says there is nothing left to find out, or `stop`. */
export async function lookAgain(
  look: () => Promise<boolean>,
  stop: AbortSignal,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<void> {
  for (const ms of LOOK_AGAIN_MS) {
    await wait(ms);
    if (stop.aborted || (await look()) || stop.aborted) return;
  }
}
