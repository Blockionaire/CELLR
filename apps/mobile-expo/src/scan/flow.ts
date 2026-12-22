import {
  CreateWineSchema,
  VintageYearSchema,
  type CreateWine,
  type LabelFacts,
  type ScanResult,
} from "@cellr/domain";
import { addBottle, createWine, moveBottle, type Spot } from "../api/bottles";
import { ApiError, type ApiClient } from "../api/client";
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
  /** A file's bytes, for the upload. */
  read(uri: string): Promise<Uint8Array>;
}

/** Whether a save of this draft may have gone through without the client knowing: its key must not be lost. */
export const uncertain = (draft: ScanDraft | null): boolean =>
  Boolean(draft && draft.saved === null && (draft.busy === "saving" || draft.attempts > 0));

/** What `start` did. */
export type StartResult =
  | { status: "started" }
  | { status: "cancelled" }
  /** The camera or the copies failed; nothing is kept. */
  | { status: "failed"; error: unknown }
  /** A save of the current scan may have gone through: it is kept, and no new scan is started. */
  | { status: "pending" };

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

/** The draft a step worked for is gone (discarded, or wiped at sign-out): the step stops. */
class DraftGoneError extends Error {
  constructor() {
    super("The scan was ended.");
    this.name = "DraftGoneError";
  }
}

/**
 * Whether a failed reading may have reached the server: no answer (sent, perhaps), or a server error. The photo
 * may then be kept there and the reading spent; reading again would do both twice. A failure before sending (a file
 * that cannot be read, a photo too large) or a refusal (rate limit, validation) is certain: nothing was kept.
 */
export function readMayHaveReached(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === "NETWORK" || error.code === "INTERNAL" || error.code === "AI_UNAVAILABLE")
  );
}

export interface ScanFlow {
  /** Takes a photo for this person and reads it. */
  start(userId: string, source: PhotoSource): Promise<StartResult>;
  /**
   * Reads the photo again, after a failure. After a failure that may have reached the server (`readUncertain`) it
   * does nothing unless `again` says the person confirmed it (it may count as another scan).
   */
  read(options?: { again?: boolean }): Promise<void>;
  choose(choice: WineChoice): void;
  /** Saves the bottle, or tries again with the same key. */
  save(): Promise<void>;
  /** Puts the saved bottle on this spot. */
  place(spot: Spot, label: string): Promise<void>;
  /**
   * Leaves the scan screen. A scan whose save may have gone through is KEPT, with its key, so that coming back and
   * trying again cannot add a second bottle; any other scan is discarded. Answers whether it was kept.
   */
  leave(): Promise<boolean>;
  /** Ends the scan whatever its state: forgets the draft (and its key) and deletes its photo files. */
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
  /**
   * Told when a bottle was saved or placed, within the session that did it, also when the scan was left meanwhile:
   * the cellar and the places change (runtime.ts invalidates their cached answers).
   */
  changed?: (userId: string) => void;
}): ScanFlow {
  const { api, store, camera, files, newKey, currentUser } = deps;
  /**
   * Which `start` is preparing a photo (camera open, file being copied). There is no draft yet for `leave` to clear,
   * so `leave`, `discard` and a newer `start` move this on, and the older preparation sends nothing and makes no draft.
   */
  let preparing = 0;

  /** After every wait: a draft that was discarded or wiped meanwhile sends nothing more. */
  const ensureCurrent = (draft: ScanDraft) => {
    if (store.get()?.id !== draft.id) throw new DraftGoneError();
  };
  /** Tells about a change, if the session that made it is still the current one. */
  const announce = (draft: ScanDraft, generation: number) => {
    if (api.generation() === generation) deps.changed?.(draft.userId);
  };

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

  const read = (options: { again?: boolean } = {}) =>
    step(
      "reading",
      (d) => d.result === null && (!d.readUncertain || options.again === true),
      async (draft) => {
        try {
          const result = await scanLabel(api, draft.photo, (uri) => files.read(uri), {
            // After the file reads, after any wait for a token and before a retry: a scan cancelled meanwhile
            // sends nothing.
            beforeSend: () => ensureCurrent(draft),
          });
          return {
            result,
            choice: defaultChoice(result),
            year: yearOf(result.facts),
            readUncertain: false,
          };
        } catch (error) {
          if (readMayHaveReached(error)) store.update(draft.id, { readUncertain: true });
          throw error;
        }
      },
    );

  return {
    async start(userId, source) {
      const previous = store.get();
      if (uncertain(previous)) return { status: "pending" };
      // Before there is a draft, `leave` and `discard` have nothing to clear: they end this preparation instead.
      const preparation = ++preparing;
      if (previous) {
        store.clear();
        await files.forget(previous.photo);
      }
      if (preparation !== preparing) return { status: "cancelled" };
      let photo: LocalPhoto | null;
      try {
        photo = await camera.take(source);
      } catch (error) {
        return { status: "failed", error }; // the camera deleted what it had made
      }
      if (!photo) return { status: "cancelled" };
      if (preparation !== preparing || currentUser() !== userId || store.get() !== null) {
        // Left (or another scan began) while the camera was open, or signed out (or in as someone else) meanwhile:
        // this photo is not this scan's, and nothing is sent.
        await files.forget(photo);
        return { status: "cancelled" };
      }
      store.start({
        userId,
        photo,
        result: null,
        readUncertain: false,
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
      return { status: "started" };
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
          const generation = api.generation();
          /** Before every send of this save (also after a wait for a token): not for a draft that is gone. */
          const current = { beforeSend: () => ensureCurrent(draft) };
          const attempts = draft.attempts + 1;
          store.update(draft.id, { attempts });
          const choice = draft.choice!;
          const wineId =
            draft.wineId ??
            (choice.kind === "existing"
              ? choice.wine.id
              : (await createWine(api, choice.wine, current)).id);
          ensureCurrent(draft);
          store.update(draft.id, { wineId });
          const saved = await addBottle(
            api,
            {
              wineId,
              year: draft.year,
              imageId: draft.result?.image.id ?? null,
              idempotencyKey: draft.key,
            },
            current,
          );
          announce(draft, generation);
          return { saved };
        },
      ),

    place: (spot, label) =>
      step(
        "placing",
        (d) => Boolean(d.saved?.bottleIds[0]),
        async (draft) => {
          const generation = api.generation();
          await moveBottle(api, draft.saved!.bottleIds[0]!, spot);
          // Also when the scan was left meanwhile (Done during a slow move): the cellar is told directly.
          announce(draft, generation);
          return { placed: { spot, label } };
        },
      ),

    async leave() {
      if (uncertain(store.get())) return true;
      preparing += 1; // a photo still being taken or prepared is not used
      const draft = store.get();
      store.clear();
      if (draft) await files.forget(draft.photo);
      return false;
    },

    async discard() {
      preparing += 1;
      const draft = store.get();
      store.clear();
      if (draft) await files.forget(draft.photo);
    },
  };
}

/**
 * For the scanner screen's effect: whenever the screen goes away (Done, Cancel, the iOS swipe that dismisses a modal,
 * the guard after a sign-out), the scan is left as `leave` leaves it. The swipe calls no button, so without this a
 * photo still being taken or prepared would be uploaded after the scanner was gone. Leaving twice is harmless.
 */
export const leaveWhenGone = (flow: Pick<ScanFlow, "leave">) => () => {
  void flow.leave();
};
