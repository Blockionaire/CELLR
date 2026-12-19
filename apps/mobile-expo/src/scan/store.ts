import type { AddBottlesResult, CreateWine, ScanResult, WineSummary } from "@cellr/domain";
import type { Spot } from "../api/bottles";
import type { LocalPhoto } from "../api/scan";

/**
 * THE SCAN IN PROGRESS: one at a time, in memory only. It holds a household's data (the photo on disk, what the label
 * says, the bottle that was added) and the pending add with its idempotency key, so it is on the wipe list
 * (wipe.ts): sign-out and a session that ends by itself empty it, and nothing written after that is kept.
 *
 * Nothing here is persisted. An add that was interrupted by closing the app is not resumed after a restart: the
 * cellar shows whether it went through. Keeping the key across a restart would mean a queue on disk to wipe as well.
 */

/** Which wine the bottle is: one the server offered, or a new one from what the label says. */
export type WineChoice =
  { kind: "existing"; wine: WineSummary } | { kind: "new"; wine: CreateWine };

export interface ScanDraft {
  /** Which draft this is. Work started for an earlier draft never writes into a later one. */
  id: number;
  /** Whose scan it is. A draft is never shown to anyone else. */
  userId: string;
  photo: LocalPhoto;
  /** The server's answer, once the photo has been read. */
  result: ScanResult | null;
  /**
   * A reading failed in a way that may have reached the server (no answer, or a server error): the photo may be
   * kept there already and the reading paid for. Reading it again is then only done on an explicit confirmation.
   */
  readUncertain: boolean;
  choice: WineChoice | null;
  year: number | null;
  /** The add's idempotency key: made with the draft, sent unchanged with every attempt to save it. */
  key: string;
  /** The wine's id once known (a new wine is created on the first attempt and reused by the next). */
  wineId: string | null;
  saved: AddBottlesResult | null;
  /** How many times saving was tried. */
  attempts: number;
  placed: { spot: Spot; label: string } | null;
  busy: "reading" | "saving" | "placing" | null;
  /** The last failure, for the screen to word. Cleared by the next attempt. */
  error: unknown;
}

export interface ScanStore {
  get(): ScanDraft | null;
  subscribe(listener: () => void): () => void;
  /** Starts a new draft, replacing any other. */
  start(fields: Omit<ScanDraft, "id">): ScanDraft;
  /** Changes the draft `id`, if it is still the current one. Answers whether it was. */
  update(id: number, patch: Partial<Omit<ScanDraft, "id" | "userId" | "key" | "photo">>): boolean;
  /** Forgets the draft. */
  clear(): void;
}

export function createScanStore(): ScanStore {
  let current: ScanDraft | null = null;
  let next = 1;
  const listeners = new Set<() => void>();
  const publish = (draft: ScanDraft | null) => {
    current = draft;
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start(fields) {
      const draft: ScanDraft = { ...fields, id: next };
      next += 1;
      publish(draft);
      return draft;
    },
    update(id, patch) {
      if (!current || current.id !== id) return false;
      publish({ ...current, ...patch });
      return true;
    },
    clear() {
      if (current) publish(null);
    },
  };
}
