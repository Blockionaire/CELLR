/**
 * HOW MANY WINES CAN BE OPENED WITHOUT INTERNET, for the one line that says so (features/account/offline-line.tsx).
 * saved-copy.ts keeps it up to date; null while nothing is known: not signed in, no copy, or not read yet.
 */
export interface CopyProgress {
  wines: number;
  /** Of those, how many have their whole page on this phone. */
  saved: number;
  /** More are on their way (offline/filler.ts). */
  filling: boolean;
  /** Not all of them fit. */
  full: boolean;
}

export interface ProgressStore {
  get(): CopyProgress | null;
  set(next: CopyProgress | null): void;
  subscribe(listener: () => void): () => void;
}

export function createProgress(): ProgressStore {
  let state: CopyProgress | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      if (JSON.stringify(next) === JSON.stringify(state)) return;
      state = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** The app's own, as offline/connection.ts has one. */
export const copyProgress = createProgress();
