/**
 * WHICH WINES WERE NOT YET READY AT THE LAST VISIT of the 3D cellar (ready.ts): what tells the next visit which ones
 * became ready meanwhile, so that each is greeted once. Per person and household, in one small file of the app's caches
 * (device/ripening-file.ts): wine ids only, never a name, a phase or a moment. Every wipe deletes it (wipe.ts). When it
 * cannot be read or written, nothing is greeted: a greeting is never worth an error.
 */
export interface TextFile {
  read(): string | null;
  write(text: string): void;
  remove(): void;
}

export interface Ripening {
  /**
   * A visit of this person in this household: the wines that were not yet ready at the last one (null: no visit known),
   * and `notYet` kept for the next.
   */
  visit(owner: string, notYet: readonly string[]): ReadonlySet<string> | null;
  /** For the next person (a cleaner): throws when the file could not be deleted. */
  clear(): void;
}

/** At most this many wines are kept per person and household: a cellar bigger than that is still told about most. */
export const MOST_KEPT = 2000;

export function createRipening(file: TextFile): Ripening {
  /** What the file holds; null: not read yet in this launch. */
  let kept: Record<string, string[]> | null = null;
  const all = (): Record<string, string[]> => {
    if (kept) return kept;
    try {
      const read: unknown = JSON.parse(file.read() ?? "{}");
      kept = Object.fromEntries(
        Object.entries(typeof read === "object" && read !== null ? read : {}).filter(
          (e): e is [string, string[]] =>
            Array.isArray(e[1]) && e[1].every((id) => typeof id === "string"),
        ),
      );
    } catch {
      kept = {};
    }
    return kept;
  };
  return {
    visit(owner, notYet) {
      const was = all()[owner];
      all()[owner] = notYet.slice(0, MOST_KEPT);
      try {
        file.write(JSON.stringify(all()));
      } catch {
        // kept for this launch only
      }
      return was ? new Set(was) : null;
    },
    clear() {
      kept = null;
      file.remove();
    },
  };
}

/**
 * One visit of the 3D cellar as a page reads it (cellar-3d.tsx): begun once, when the places and every wine's ripeness
 * are there, and read as a store (`subscribe`, `current`): the wines that became ready since the last visit.
 */
export function createVisit() {
  let newly: readonly string[] | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    current: (): readonly string[] | null => newly,
    /** The visit, once: `run` asks the file and keeps what is not ready yet for the next one. */
    begin(run: () => readonly string[]) {
      if (newly) return;
      newly = run();
      for (const listener of listeners) listener();
    },
  };
}
