import {
  CreateWineSchema,
  VintageYearSchema,
  type CreateWine,
  type LabelFacts,
  type ScanResult,
} from "@cellr/domain";
import { addBottle, createWine, moveBottle, type Spot } from "../api/bottles";
import type { ApiClient } from "../api/client";
import { scanLabel, type LocalPhoto } from "../api/scan";
import type { ScanDraft, ScanStore, WineChoice } from "./store";

/**
 * SCAN → SAVE ONE BOTTLE → PLACE IT (Phase 0, step 2; protocol T5 to T7). Plain TypeScript over the API calls, so
 * every step and every failure is unit-tested without a phone:
 *
 * 1. `start`: the camera (or the photo library) gives a photo; a draft is made with a fresh idempotency key; the photo
 *    goes to `POST /api/v1/scans`, which answers what wine it is.
 * 2. `save`: `POST /api/v1/bottles` for one bottle with the draft's key. A failure keeps the key, and `save` again
 *    sends the very same key: the server adds the bottle once, and a retry after a lost answer gets the first answer
 *    back (`replayed`). A wine the label names but the household does not have yet is created first
 *    (`POST /api/v1/wines`, which answers the existing wine when it is already there, so repeating it is harmless).
 * 3. `place`: `PATCH /api/v1/bottles/:id { action: "move" }` to a free spot. Repeating it is harmless too.
 *
 * Nothing is retried behind the person's back: a failure is shown, and the person decides to try again.
 */

/** Where a photo comes from. The library is there so that a prepared label photo can be used (Phase 0). */
export type PhotoSource = "camera" | "library";

export interface Camera {
  /** A photo ready to upload, or null when the person cancelled or refused the permission. */
  take(source: PhotoSource): Promise<LocalPhoto | null>;
}

/** The photo files on this device. */
export interface PhotoFiles {
  /** Deletes the files of this photo. Never throws. */
  forget(photo: LocalPhoto): Promise<void>;
}

/** What the label says, as a new wine the server will accept, or null when too little was read. */
export function proposalOf(facts: LabelFacts | null): CreateWine | null {
  if (!facts?.producer || !facts.name || !facts.type) return null;
  const parsed = CreateWineSchema.safeParse({
    producer: facts.producer,
    name: facts.name,
    type: facts.type,
    ...(facts.countryCode ? { countryCode: facts.countryCode } : {}),
    ...(facts.region ? { region: facts.region } : {}),
  });
  return parsed.success ? parsed.data : null;
}

/** The year the label shows, if it is one the server accepts; null for non-vintage or unread. */
export function yearOf(facts: LabelFacts | null): number | null {
  if (!facts || facts.nonVintage) return null;
  const parsed = VintageYearSchema.safeParse(facts.year);
  return parsed.success ? parsed.data : null;
}

/** The wine to use without asking: the one the server is sure of, or a new one when it knows none. */
export function defaultChoice(result: ScanResult): WineChoice | null {
  const [first] = result.matches;
  if (result.outcome === "found" && first) return { kind: "existing", wine: first.wine };
  if (result.outcome === "new") {
    const wine = proposalOf(result.facts);
    return wine ? { kind: "new", wine } : null;
  }
  return null; // "choose": the person picks; "unread": nothing to pick
}

export interface ScanFlow {
  /** Takes a photo for this person and reads it. Answers false when no photo was taken. */
  start(userId: string, source: PhotoSource): Promise<boolean>;
  /** Reads the photo again, after a failure. */
  read(): Promise<void>;
  choose(choice: WineChoice): void;
  /** Saves the bottle, or tries again with the same key. */
  save(): Promise<void>;
  /** Puts the saved bottle on this spot. */
  place(spot: Spot, label: string): Promise<void>;
  /** Ends the scan: forgets the draft and deletes its photo files. */
  discard(): Promise<void>;
}

export function createScanFlow(deps: {
  api: ApiClient;
  store: ScanStore;
  camera: Camera;
  files: PhotoFiles;
  /** A new UUID for an add's idempotency key. */
  newKey: () => string;
  /** Who is signed in now. A photo taken while the session changed hands is thrown away. */
  currentUser: () => string | null;
}): ScanFlow {
  const { api, store, camera, files, newKey, currentUser } = deps;

  /** Runs `work` for the current draft; a draft replaced or wiped meanwhile is never written to. */
  async function step(
    busy: NonNullable<ScanDraft["busy"]>,
    ready: (draft: ScanDraft) => boolean,
    work: (draft: ScanDraft) => Promise<Partial<ScanDraft>>,
  ): Promise<void> {
    const draft = store.get();
    if (!draft || draft.busy || !ready(draft)) return;
    store.update(draft.id, { busy, error: null });
    try {
      const patch = await work(draft);
      store.update(draft.id, { ...patch, busy: null });
    } catch (error) {
      store.update(draft.id, { busy: null, error });
    }
  }

  const read = () =>
    step(
      "reading",
      (d) => d.result === null,
      async (draft) => {
        const result = await scanLabel(api, draft.photo);
        return { result, choice: defaultChoice(result), year: yearOf(result.facts) };
      },
    );

  return {
    async start(userId, source) {
      const previous = store.get();
      if (previous) {
        store.clear();
        await files.forget(previous.photo);
      }
      const photo = await camera.take(source);
      if (!photo) return false;
      if (currentUser() !== userId) {
        // Signed out (or in as someone else) while the camera was open: this photo belongs to nobody now.
        await files.forget(photo);
        return false;
      }
      store.start({
        userId,
        photo,
        result: null,
        choice: null,
        year: null,
        key: newKey(),
        wineId: null,
        saved: null,
        attempts: 0,
        placed: null,
        busy: null,
        error: null,
      });
      await read();
      return true;
    },

    read,

    choose(choice) {
      const draft = store.get();
      if (!draft || draft.busy || draft.saved) return;
      // The key stays: if an earlier attempt did go through, the server answers that one (`replayedDifferent`)
      // and adds nothing, whatever was chosen since.
      store.update(draft.id, { choice, wineId: null, error: null });
    },

    save: () =>
      step(
        "saving",
        (d) => d.result !== null && d.choice !== null && d.saved === null,
        async (draft) => {
          const attempts = draft.attempts + 1;
          store.update(draft.id, { attempts });
          const choice = draft.choice!;
          const wineId =
            draft.wineId ??
            (choice.kind === "existing" ? choice.wine.id : (await createWine(api, choice.wine)).id);
          store.update(draft.id, { wineId });
          const saved = await addBottle(api, {
            wineId,
            year: draft.year,
            imageId: draft.result?.image.id ?? null,
            idempotencyKey: draft.key,
          });
          return { saved };
        },
      ),

    place: (spot, label) =>
      step(
        "placing",
        (d) => Boolean(d.saved?.bottleIds[0]),
        async (draft) => {
          await moveBottle(api, draft.saved!.bottleIds[0]!, spot);
          return { placed: { spot, label } };
        },
      ),

    async discard() {
      const draft = store.get();
      store.clear();
      if (draft) await files.forget(draft.photo);
    },
  };
}
