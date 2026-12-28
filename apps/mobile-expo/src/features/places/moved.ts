import type { Step } from "./move-many";

/** Bottles the move screen moved for a page that asked for it: what that page says, and takes back with its Undo. */
export interface MovedNote {
  steps: readonly Step[];
  /** The place they went to; null: off their spots. */
  place: string | null;
}

const NONE: readonly MovedNote[] = [];

/**
 * What was moved for each wine's page (vintage id), until that page is on the screen again and says it, with Undo
 * (features/cellar/many-bottles.tsx). The page listens, since moves that were still on their way when the person went
 * back come in later. In memory: gone when the app closes and at sign-out (wipe.ts).
 */
export class MovedNotes {
  private notes = new Map<string, readonly MovedNote[]>();
  private readonly pages = new Map<string, (notes: readonly MovedNote[]) => void>();

  add(vintageId: string, note: MovedNote): void {
    if (note.steps.length === 0) return;
    this.notes.set(vintageId, [...this.of(vintageId), note]);
    this.tell(vintageId);
  }

  /** What still waits for this page. */
  of(vintageId: string): readonly MovedNote[] {
    return this.notes.get(vintageId) ?? NONE;
  }

  clear(): void {
    this.notes = new Map();
  }

  /** A page that is on the screen: hears at once what waits for it, and what comes in later. Each is said once. */
  hear(vintageId: string, page: (notes: readonly MovedNote[]) => void): () => void {
    this.pages.set(vintageId, page);
    this.tell(vintageId);
    return () => {
      if (this.pages.get(vintageId) === page) this.pages.delete(vintageId);
    };
  }

  private tell(vintageId: string) {
    const page = this.pages.get(vintageId);
    const notes = this.of(vintageId);
    if (!page || notes.length === 0) return;
    this.notes.delete(vintageId);
    page(notes);
  }
}

export const movedNotes = new MovedNotes();
