import type {
  AddBottlesResult,
  CreateWine,
  DraftFields,
  ScanResult,
  WineSummary,
} from "@cellr/domain";
import type { Spot } from "../api/bottles";
import type { LocalPhoto } from "../api/scan";
import type { ScanAdd } from "./flow";
import type { UsedRecord } from "./review";

/**
 * THE SCAN IN PROGRESS: one at a time, in memory only. It holds a household's data (the photo on disk, what the label
 * says, the bottle that was added) and the pending add with its idempotency key, so it is on the wipe list
 * (wipe.ts): sign-out and a session that ends by itself empty it, and nothing written after that is kept.
 *
 * It belongs to one person AND one household: the server adds a bottle to the person's active household, so a scan
 * made in household A must never be saved in B. When either changes, the flow drops it (scan/flow.ts,
 * `scopeChanged`, wired in scan/scope.ts), also while a step of it is on its way.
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
  /**
   * The household that was active when it began: its bottle goes there or nowhere. Null only where the flow was made
   * without a household to bind to (some tests).
   */
  householdId: string | null;
  photo: LocalPhoto;
  /** The server's answer, once the photo has been read. */
  result: ScanResult | null;
  /**
   * A reading failed in a way that may have reached the server (no answer, or a server error): the photo may be
   * kept there already and the reading paid for. Reading it again is then only done on an explicit confirmation.
   */
  readUncertain: boolean;
  /**
   * The AI consent gate (scan/consent-gate.ts) said no photo may be sent yet: nothing was read. The screen leads to
   * the consent; reading again after it is given sends the photo.
   */
  consentNeeded: boolean;
  /** The wine the bottle will be: an existing one, or a new one made from `fields`. Null: not chosen (yet). */
  choice: WineChoice | null;
  /**
   * The new wine's fields as the review shows them, editable: started from what the label says (and the kind the
   * grape suggests, scan/review.ts), kept while another wine is tried. Picking "a new wine" makes `choice` of them.
   */
  fields: DraftFields;
  /** The external source's record the person used for the new wine (scan/review.ts); null: none. */
  record: UsedRecord | null;
  /** The review is on the new wine's fields (rather than on a wine that exists). */
  editingNew: boolean;
  year: number | null;
  /** The add's idempotency key: made with the draft, sent unchanged with every attempt to save it. */
  key: string;
  /** The wine's id once known (a new wine is created on the first attempt and reused by the next). */
  wineId: string | null;
  saved: AddBottlesResult | null;
  /** How many times saving was tried. */
  attempts: number;
  /**
   * The add the first attempt sent (how many, where, price, date): sent again unchanged while that attempt may have
   * gone through. Null for a scan saved as one plain bottle.
   */
  sent: ScanAdd | null;
  placed: { spot: Spot; label: string } | null;
  /** It went to the wishlist instead of the cellar: leaving the scanner ends it. */
  wished?: boolean;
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
  update(
    id: number,
    patch: Partial<Omit<ScanDraft, "id" | "userId" | "householdId" | "key" | "photo">>,
  ): boolean;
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
