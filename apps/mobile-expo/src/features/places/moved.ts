import type { Step } from "./move-many";

/** Bottles the move screen moved for a page that asked for it: what that page says, and takes back with its Undo. */
export interface MovedNote {
  steps: readonly Step[];
  /** The place they went to; null: off their spots. */
  place: string | null;
}

const NONE: readonly MovedNote[] = [];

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
 */
export class MovedNotes {
  private notes = new Map<string, readonly MovedNote[]>();
  private readonly pages = new Map<string, (notes: readonly MovedNote[]) => void>();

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

  clear(): void {
    this.notes = new Map();
  }

  /** A page that is on the screen: hears at once what waits for it, and what comes in later. Each is said once. */
  hear(scope: string, vintageId: string, page: (notes: readonly MovedNote[]) => void): () => void {
    const key = pageKey(scope, vintageId);
    this.pages.set(key, page);
    this.tell(key);
    return () => {
      if (this.pages.get(key) === page) this.pages.delete(key);
    };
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
