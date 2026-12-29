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
 * THE SCAN IN PROGRESS: one at a time, in memory. It holds a household's data (the photo on disk, what the label
 * says, the bottle that was added) and the pending add with its idempotency key, so it is on the wipe list
 * (wipe.ts): sign-out and a session that ends by itself empty it, and nothing written after that is kept.
 *
 * It belongs to one person AND one household: the server adds a bottle to the person's active household, so a scan
 * made in household A must never be saved in B. When either changes, the flow drops it (scan/flow.ts,
 * `scopeChanged`, wired in scan/scope.ts), also while a step of it is on its way.
 *
 * What is in here is kept on the device too, sealed, so that closing the app does not lose it (scan/kept-scan.ts): it is
 * offered at the next start, and nothing of it is sent by itself.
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
  /** The vintage is decided, by the label or the person: `year` null is then non-vintage, not unknown. */
  vintageSet?: boolean;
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
  /** How many, their price and date, as last filled in right. */
  bottles?: Omit<ScanAdd, "place">;
  /** Where they go: undefined while not chosen, null: not placed yet. */
  place?: ScanAdd["place"] | undefined;
  /** While `busy` is "reading": the photo is about to be sent, or was. */
  posting?: boolean;
  /** The app was closed before the label was read, and nothing else says why it was not. */
  interrupted?: boolean;
  /**
   * Opened again after the app was closed, with a save that was tried: whether it went through is asked by its key before
   * anything of it is sent (scan/flow.ts).
   */
  unasked?: boolean;
  /** It went to the wishlist instead of the cellar: leaving the scanner ends it. */
  wished?: boolean;
  busy: "reading" | "saving" | "placing" | "asking" | null;
  /** The last failure, for the screen to word. Cleared by the next attempt. */
  error: unknown;
}

export interface ScanStore {
  get(): ScanDraft | null;
  subscribe(listener: () => void): () => void;
  /** Starts a new draft, replacing any other. `id`: one that was reserved for it. */
  start(fields: Omit<ScanDraft, "id">, id?: number): ScanDraft;
  /** The id of a draft that is still to come. */
  reserve(): number;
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
    start(fields, id = next++) {
      const draft: ScanDraft = { ...fields, id };
      publish(draft);
      return draft;
    },
    reserve: () => next++,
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
