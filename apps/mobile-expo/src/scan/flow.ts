import {
  type AddBottlesResult,
  CreateWineSchema,
  suggestedType,
  VintageYearSchema,
  type CreateWine,
  type DraftFields,
  type LabelFacts,
  type ScanResult,
} from "@cellr/domain";
import {
  addBottle,
  addBottles,
  createWine,
  moveBottle,
  placeRefused,
  type Spot,
} from "../api/bottles";
import { lookupAdds } from "../api/add-lookup";
import { ApiError, NotSentError, PersonChangedError, type ApiClient } from "../api/client";
import { scanLabel, type LocalPhoto } from "../api/scan";
import type { AiConsentGate } from "./consent-gate";
import { BY_HAND, isByHand, photoIdOf } from "./by-hand";
import { EMPTY_FIELDS, newWineOf, recordAfter, reviewOf, type UsedRecord } from "./review";
import type { KeptAnswer } from "./batch-kept";
import type { KeptScans } from "./kept-scan";
import type { ScanDraft, ScanStore, WineChoice } from "./store";

/**
 * SCAN → SAVE ONE BOTTLE → PLACE IT (Phase 0, step 2; protocol T5 to T7). Plain TypeScript over the API calls, so
 * every step and every failure is unit-tested without a phone:
 *
 * 1. `start`: the camera (or the photo library) gives a photo; a draft is made with a fresh idempotency key; the photo
 *    goes to `POST /api/v1/scans`, which answers what wine it is.
 * 2. `save`: `POST /api/v1/bottles` with the draft's key: one bottle, or as many as the person says with their place,
 *    price and purchase date (`ScanAdd`, the fields add by hand has). A failure keeps the key, and `save` again
 *    sends the very same key: the server adds the bottle once, and a retry after a lost answer gets the first answer
 *    back (`replayed`). A wine the label names but the household does not have yet is created first
 *    (`POST /api/v1/wines`, which answers the existing wine when it is already there, so repeating it is harmless).
 * 3. `place`: `PATCH /api/v1/bottles/:id { action: "move" }` to a free spot. Repeating it is harmless too.
 *
 * Nothing is retried behind the person's back: a failure is shown, and the person decides to try again.
 *
 * CLOSING THE APP does not lose it (scan/kept-scan.ts keeps it on the device, sealed; docs/mobile/KEPT-BATCH.md): `kept`
 * says what there is, `open` makes it the draft again. That sends no photo and adds no bottle. When a save was tried, the
 * server is asked by its key whether the bottles are in (`unasked`), at once and otherwise before the next try.
 */

/** Where a photo comes from. The library is there so that a prepared label photo can be used (Phase 0). */
export type PhotoSource = "camera" | "library";

/** A photo file as the viewfinder's camera wrote it: whoever gets one sees to it that it is deleted. */
export interface TakenFile {
  uri: string;
  width: number;
  height: number;
}

/**
 * The app's own viewfinder as a source of photos (features/add/viewfinder-model.ts): takes one now, or null when it is
 * already taking one or is gone. Only where the photo comes from differs: everything after it is as for the others.
 */
export interface Viewfinder {
  shoot(): Promise<TakenFile | null>;
}

export interface Camera {
  /**
   * A photo ready to upload, or null when the person cancelled. Throws PermissionDeniedError when the camera may not
   * be used (the screen then leads to the iPhone's Settings), anything else when the photo could not be made.
   * `taken` is called once there is a photo, before its copies are made. It always answers within a while then
   * (device/camera.ts), so whoever waits for it is never held up for good.
   */
  take(source: PhotoSource | Viewfinder, taken?: () => void): Promise<LocalPhoto | null>;
}

/** The person (or a restriction on the phone) refused this app the camera: only Settings can change that now. */
export class PermissionDeniedError extends Error {
  readonly source: PhotoSource;
  constructor(source: PhotoSource) {
    super("The camera may not be used.");
    this.name = "PermissionDeniedError";
    this.source = source;
  }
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

/**
 * The last save with a count and place (`ScanAdd`) was refused because its spot was taken meanwhile (409), or its place
 * was deleted or made smaller (api/bottles.ts, `placeRefused`). That try added nothing: the flow forgets what it sent
 * (`sent`), and another place may be chosen for the same key. An earlier try whose answer was lost may still have gone
 * through: a taken spot rules that out (the server answers a known key before it looks at the spot), a place that is
 * gone does not (it is looked up first). The key stays, so the next save is then answered with that first add
 * (`replayed`, `replayedDifferent`) and adds nothing twice. Kept on the draft, not read from `error`, so that correcting the wine or the
 * vintage afterwards (which clears the error) does not lock the place again. (A plain one-bottle save never has
 * `sent`; the screens always save with a `ScanAdd`.)
 */
export const spotRefused = (draft: ScanDraft | null): boolean =>
  Boolean(
    draft &&
    draft.saved === null &&
    draft.busy === null &&
    draft.attempts > 0 &&
    draft.sent === null,
  );

/**
 * Where the bottles go, and how many, may still be chosen: before any save, or after a save refused for its spot. Not
 * while a save is on its way, nor after one that may have gone through (it is sent again exactly as it was).
 */
export const placeOpen = (draft: ScanDraft | null): boolean =>
  Boolean(draft && draft.busy === null && (draft.attempts === 0 || draft.sent === null));

/**
 * Something was filled in under a photo that was not read (`byHand`), and nothing was done with it yet. Without a
 * connection it cannot be saved, so leaving the scanner keeps it: "Try another photo" ends it.
 */
export const filledIn = (draft: ScanDraft | null): boolean =>
  Boolean(
    draft &&
    isByHand(draft.result) &&
    draft.saved === null &&
    !draft.wished &&
    (draft.choice !== null ||
      draft.year !== null ||
      draft.fields.producer.trim() !== "" ||
      draft.fields.name.trim() !== ""),
  );

/** What `start` did. */
export type StartResult =
  | { status: "started" }
  | { status: "cancelled" }
  /** The camera or the copies failed; nothing is kept. */
  | { status: "failed"; error: unknown }
  /** A save of the current scan may have gone through: it is kept, and no new scan is started. */
  | { status: "pending" };

/**
 * What the label says, as a new wine the server will accept, or null when too little was read. The kind is the
 * label's, or else the one its grapes or appellation settle (`suggestedType`: "Chardonnay" is white), as the web's
 * review starts it.
 */
export function proposalOf(facts: LabelFacts | null): CreateWine | null {
  const type = facts ? (facts.type ?? suggestedType(facts)) : null;
  if (!facts?.producer || !facts.name || !type) return null;
  const parsed = CreateWineSchema.safeParse({
    producer: facts.producer,
    name: facts.name,
    type,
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

/**
 * The wine to use without asking (scan/review.ts, the web's rules): the one the server found, when the label does
 * not contradict it; a new one from the label's fields when it knows none. Null when the person must pick (several
 * candidates, or a found wine the label differs from) or fill something in (a label not read, a field missing).
 */
export function defaultChoice(result: ScanResult): WineChoice | null {
  const review = reviewOf(result);
  if (review.match && review.reliable) return { kind: "existing", wine: review.match };
  if (!review.startsNew || result.outcome === "unread") return null;
  const wine = newWineOf(review.start);
  return wine ? { kind: "new", wine } : null;
}

/** A withdrawal was tapped after the gate let the photo through: it is not sent (scan/consent-gate.ts). */
class WithdrawnMeanwhileError extends Error {
  constructor() {
    super("The consent was withdrawn meanwhile.");
    this.name = "WithdrawnMeanwhileError";
  }
}

/** The device could not note that a photo is being sent, and holds a note that it was not: so it is not sent. */
class NotNotedError extends Error {
  constructor() {
    super("The device could not note the reading.");
    this.name = "NotNotedError";
  }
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
  if (error instanceof NotSentError) return false;
  return (
    error instanceof ApiError &&
    (error.code === "NETWORK" || error.code === "INTERNAL" || error.code === "AI_UNAVAILABLE")
  );
}

/** What the person said about the bottles of a scan before saving: as add by hand has it (features/add/details.ts). */
export interface ScanAdd {
  /** 1 to MAX_BOTTLES_PER_ADD. */
  quantity: number;
  priceCents: number | null;
  purchasedAt: string | null;
  /** The first bottle's spot (the others take the place's next free spots), or null: not placed yet. */
  place: { spot: Spot; label: string } | null;
}

export interface ScanFlow {
  /** Takes a photo for this person and reads it. */
  start(userId: string, source: PhotoSource | Viewfinder): Promise<StartResult>;
  /**
   * Reads the photo again, after a failure. After a failure that may have reached the server (`readUncertain`) it
   * does nothing unless `again` says the person confirmed it (it may count as another scan).
   */
  read(options?: { again?: boolean }): Promise<void>;
  /**
   * The photo was not read (a failure, or no consent): the person fills the wine in under it (scan/by-hand.ts). Sends
   * nothing. The draft, its photo on screen and its key stay.
   */
  byHand(): void;
  choose(choice: WineChoice): void;
  /**
   * The new wine's fields were changed, or "a new wine" was picked: the choice becomes the wine these fields make
   * (none while one is missing). The key stays, as with `choose`. `record`: the external source's record used from now
   * on, or null for none any more; left out, it stays, less the fields that changed.
   */
  editNew(fields: DraftFields, record?: UsedRecord | null): void;
  /** The vintage was changed (null: non-vintage). */
  setYear(year: number | null): void;
  /** How many, their price and date were filled in; where they go was chosen (undefined: not any more). Not while `sent` stands. */
  setBottles(bottles: NonNullable<ScanDraft["bottles"]>): void;
  setPlace(place: ScanDraft["place"]): void;
  /**
   * Saves the bottle, or tries again with the same key. With `add`, the bottles the person asked for, in one add
   * (and placed, when a place was chosen). A retry with other details sends the same key: the server answers the
   * first add (`replayedDifferent`) and adds nothing.
   */
  save(add?: ScanAdd): Promise<void>;
  /** Puts the saved bottle on this spot. */
  place(spot: Spot, label: string): Promise<void>;
  /** The scan went to the wishlist (true), or was taken off it again. */
  wished(on: boolean): void;
  /**
   * Leaves the scan screen. A scan whose save may have gone through is KEPT, with its key, so that coming back and
   * trying again cannot add a second bottle, and so is a wine filled in by hand (`filledIn`); any other scan is
   * discarded. Answers whether it was kept.
   */
  leave(): Promise<boolean>;
  /** Ends the scan whatever its state: forgets the draft (and its key) and deletes its photo files. */
  discard(): Promise<void>;
  /** What of this person is on the device from before the app was closed: none while there is a scan in memory. */
  kept(): Promise<KeptAnswer>;
  /** They read that it is gone (`kept` answered `gone`): it is not said again. */
  told(): Promise<void>;
  /** Goes on with it: it is the scan now. `damaged`: it could not be read, and is gone. Null: there is none. */
  open(): Promise<{ damaged: number } | null>;
  /** Deletes it, not opened. Rejects when anything of it may still be there. */
  discardKept(): Promise<void>;
  /** This household was left or deleted by this person: a scan of it goes, in memory and on the device. Never rejects. */
  householdGone(householdId: string): Promise<void>;
  /**
   * The person or the active household is now this (scan/scope.ts calls it whenever either may have changed): a
   * scan of anyone or any household else is dropped, key and photo files included, and so is a photo still being
   * taken. A step of it on its way sends nothing more, and its answer lands nowhere. `householdId` undefined: not
   * known (yet), which drops nothing. Answers whether a scan was dropped.
   */
  scopeChanged(userId: string | null, householdId: string | null | undefined): Promise<boolean>;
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
   * The household active now, as the app knows it (`GET /me`), or undefined while it is not known. With it, a draft
   * is bound to the household it began in, and a step for it stops when another one is active. Without it (some
   * tests), drafts are bound to the person only.
   */
  currentHousehold?: () => string | null | undefined;
  /** Asked before a photo is sent to be read (scan/consent-gate.ts). Without it, photos are always sent. */
  consent?: AiConsentGate;
  /**
   * Told when a bottle was saved or placed, within the session that did it, also when the scan was left meanwhile:
   * the cellar and the places change (runtime.ts invalidates their cached answers).
   */
  changed?: (userId: string) => void;
  /** Keeps the scan on the device (scan/kept-scan.ts). Without it, closing the app loses it. */
  kept?: KeptScans;
}): ScanFlow {
  const { api, store, camera, files, newKey, currentUser, kept } = deps;
  /**
   * Which `start` is preparing a photo (camera open, file being copied). There is no draft yet for `leave` to clear,
   * so `leave`, `discard` and a newer `start` move this on, and the older preparation sends nothing and makes no draft.
   */
  let preparing = 0;

  /** Whether another household than the draft's is active now (a known one: unknown is not another). */
  const foreign = (draft: ScanDraft) => {
    if (!deps.currentHousehold) return false;
    const now = deps.currentHousehold();
    return now !== undefined && now !== draft.householdId;
  };
  /** It is of another household than the active one, and of the same person: on the device it waits for its own. */
  const waitsThere = (draft: ScanDraft) => {
    if (currentUser() === draft.userId && foreign(draft)) kept?.leave();
  };
  /** Drops the draft and its photo, if it is still the current one. */
  const drop = (draft: ScanDraft) => {
    if (store.get()?.id !== draft.id) return;
    preparing += 1;
    waitsThere(draft);
    store.clear();
    void files.forget(draft.photo);
  };
  /**
   * After every wait: a draft that was discarded or wiped meanwhile sends nothing more, and neither does one of
   * another household than the active one (it is dropped: its bottle must not go to the household now active).
   */
  const ensureCurrent = (draft: ScanDraft) => {
    if (store.get()?.id === draft.id && foreign(draft)) drop(draft);
    if (store.get()?.id !== draft.id) throw new DraftGoneError();
  };
  /**
   * The household a step of this draft is meant for (api/household-header.ts): the one the scan began in, also when
   * the screens have moved on meanwhile, so that the server refuses it rather than saving it elsewhere.
   */
  const meantFor = (draft: ScanDraft) =>
    draft.householdId ? { household: draft.householdId } : {};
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
    if (draft && foreign(draft)) return drop(draft);
    if (!draft || draft.busy || !ready(draft)) return;
    store.update(draft.id, { busy, error: null });
    try {
      const patch = await work(draft);
      store.update(draft.id, { ...patch, busy: null });
    } catch (error) {
      // The server refused the person this scan was made for (H5): the session changed under it. The scan and its
      // photo are dropped, not kept for a retry; the runtime reads the session and consent again.
      if (error instanceof PersonChangedError) return drop(draft);
      store.update(draft.id, { busy: null, error });
    }
  }

  const goneSince = () =>
    new ApiError(
      "CONFLICT",
      "These bottles were already added, and they are no longer in the cellar.",
      false,
      null,
      409,
    );
  /** What this scan's key added before the app was closed; null: nothing that the server knows of. */
  async function addedBefore(draft: ScanDraft): Promise<AddBottlesResult | null> {
    const adds = await lookupAdds(api, [draft.key], {
      beforeSend: () => ensureCurrent(draft),
      ...meantFor(draft),
    }).catch((error: unknown) => {
      // a server that does not know the question: the key itself still adds once
      if (error instanceof ApiError && error.status === 404) return [];
      throw error;
    });
    ensureCurrent(draft);
    const known = adds.find((add) => add.key === draft.key);
    if (known && !known.result) throw goneSince();
    return known?.result ?? null;
  }
  const ask = () =>
    step(
      "asking",
      (d) => d.unasked === true && d.saved === null,
      async (draft) => {
        const generation = api.generation();
        const saved = await addedBefore(draft);
        if (!saved) return { unasked: false };
        announce(draft, generation);
        return { unasked: false, saved };
      },
    );

  let opening: Promise<{ damaged: number } | null> | null = null;
  async function openKept() {
    if (!kept || store.get()) return null;
    const preparation = ++preparing;
    const opened = await kept.open();
    if (!opened) return null;
    if (preparation === preparing && opened.adopt()) {
      void ask();
      return { damaged: 0 };
    }
    for (const uri of opened.files)
      await files.forget({ uri, width: 0, height: 0, thumbUri: null });
    // its one record could not be read: there is nothing to go on with, now or later
    if (opened.damaged > 0) await kept.discard().catch(() => undefined);
    return opened.damaged > 0 ? { damaged: opened.damaged } : null;
  }

  const read = (options: { again?: boolean } = {}) =>
    step(
      "reading",
      (d) => d.result === null && (!d.readUncertain || options.again === true),
      async (draft) => {
        // The one gate before a photo is sent to be read (scan/consent-gate.ts): asked every time, before the files
        // are read. Not granted: nothing is read or sent.
        // The withdrawals tapped so far, read before the gate is asked: one tapped later, also while the files are
        // read, a token is renewed or before the retry after a 401, stops the photo right before it would leave.
        const consent = deps.consent;
        const since = consent?.withdrawals?.(draft.userId);
        store.update(draft.id, { posting: false, interrupted: false });
        if (consent) {
          const answer = await consent.beforeSendingPhoto(draft.userId);
          ensureCurrent(draft);
          if (answer !== "granted") return { consentNeeded: true };
        }
        try {
          // said on the device before it goes, so that it is never read twice without being asked for
          store.update(draft.id, { posting: true });
          if (kept && !(await kept.beforeReading(draft.key))) throw new NotNotedError();
          ensureCurrent(draft);
          const result = await scanLabel(api, draft.photo, (uri) => files.read(uri), {
            ...meantFor(draft),
            // After the file reads, after any wait for a token and before a retry: a scan cancelled meanwhile
            // sends nothing, and neither does one whose consent was withdrawn meanwhile.
            beforeSend: () => {
              ensureCurrent(draft);
              if (since !== undefined && consent?.withdrawals?.(draft.userId) !== since)
                throw new WithdrawnMeanwhileError();
            },
          });
          // The server found no consent (withdrawn elsewhere meanwhile, say): nothing went to the AI. The photo is
          // kept and the scanner asks, as when the gate said so; consent is read afresh before it asks.
          if (result.outcome === "unread" && result.reason === "consent")
            return { consentNeeded: true, readUncertain: false };
          const review = reviewOf(result);
          return {
            result,
            choice: defaultChoice(result),
            fields: review.start,
            record: null,
            editingNew: review.startsNew,
            year: yearOf(result.facts),
            vintageSet: yearOf(result.facts) !== null || result.facts?.nonVintage === true,
            readUncertain: false,
            consentNeeded: false,
          };
        } catch (error) {
          // nothing was sent: the photo is kept and the scanner asks, as when the gate says no
          if (error instanceof WithdrawnMeanwhileError)
            return { consentNeeded: true, readUncertain: false };
          if (readMayHaveReached(error)) store.update(draft.id, { readUncertain: true });
          throw error;
        }
      },
    );

  async function end() {
    preparing += 1;
    const draft = store.get();
    store.clear();
    if (!draft) return;
    await files.forget(draft.photo);
    await kept?.written(); // off the device too
  }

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
      // The household this scan is for: the one active now. Not known yet (the app is still asking): no scan.
      const householdId = deps.currentHousehold ? deps.currentHousehold() : null;
      if (householdId === undefined) return { status: "cancelled" };
      let photo: LocalPhoto | null;
      try {
        photo = await camera.take(source);
      } catch (error) {
        return { status: "failed", error }; // the camera deleted what it had made
      }
      if (!photo) return { status: "cancelled" };
      if (
        preparation !== preparing ||
        currentUser() !== userId ||
        (deps.currentHousehold !== undefined && deps.currentHousehold() !== householdId) ||
        store.get() !== null
      ) {
        // Left (or another scan began) while the camera was open, signed out (or in as someone else), or another
        // household became active meanwhile: this photo is not this scan's, and nothing is sent.
        await files.forget(photo);
        return { status: "cancelled" };
      }
      store.start({
        userId,
        householdId,
        photo,
        result: null,
        readUncertain: false,
        consentNeeded: false,
        choice: null,
        fields: EMPTY_FIELDS,
        record: null,
        editingNew: false,
        year: null,
        key: newKey(),
        wineId: null,
        saved: null,
        attempts: 0,
        sent: null,
        placed: null,
        busy: null,
        error: null,
      });
      await read();
      return { status: "started" };
    },

    read,

    byHand() {
      const draft = store.get();
      if (!draft || draft.busy || draft.saved || draft.result) return;
      store.update(draft.id, {
        result: BY_HAND,
        fields: EMPTY_FIELDS,
        record: null,
        editingNew: true,
        readUncertain: false,
        consentNeeded: false,
        interrupted: false,
        error: null,
      });
    },

    wished(on) {
      const draft = store.get();
      if (draft) store.update(draft.id, { wished: on });
    },

    choose(choice) {
      const draft = store.get();
      if (!draft || draft.busy || draft.saved) return;
      // The key stays: if an earlier attempt did go through, the server answers that one (`replayedDifferent`)
      // and adds nothing, whatever was chosen since.
      store.update(draft.id, {
        choice,
        editingNew: choice.kind === "new",
        wineId: null,
        error: null,
      });
    },

    editNew(fields, given) {
      const draft = store.get();
      if (!draft || draft.busy || draft.saved || !draft.result) return;
      const record = recordAfter(draft.record, draft.fields, fields, given);
      const wine = newWineOf(fields, record);
      store.update(draft.id, {
        fields,
        record,
        editingNew: true,
        choice: wine ? { kind: "new", wine } : null,
        wineId: null,
        error: null,
      });
    },

    setYear(year) {
      const draft = store.get();
      if (!draft || draft.busy || draft.saved) return;
      const parsed = VintageYearSchema.safeParse(year);
      if (parsed.success)
        store.update(draft.id, { year: parsed.data, vintageSet: true, error: null });
    },

    setBottles(bottles) {
      const draft = store.get();
      if (draft && !draft.saved && placeOpen(draft)) store.update(draft.id, { bottles });
    },

    setPlace(place) {
      const draft = store.get();
      if (draft && !draft.saved && placeOpen(draft)) store.update(draft.id, { place });
    },

    save: (add) =>
      step(
        "saving",
        (d) => d.result !== null && d.choice !== null && d.saved === null,
        async (draft) => {
          const generation = api.generation();
          /** Before every send of this save (also after a wait for a token): not for a draft that is gone. */
          const current = { beforeSend: () => ensureCurrent(draft), ...meantFor(draft) };
          // tried before the app was closed, and not known yet whether that went through: asked before anything is sent
          if (draft.unasked) {
            const before = await addedBefore(draft);
            store.update(draft.id, { unasked: false });
            if (before) {
              announce(draft, generation);
              return { saved: before };
            }
          }
          const attempts = draft.attempts + 1;
          // After an attempt that may have gone through, the add is sent again exactly as it was (its count, place,
          // price and date), whatever the screen holds. A spot refused for sure (409) forgets it (below), so what the
          // screen holds now goes, never the old spot.
          const sending = add && draft.sent ? draft.sent : add;
          store.update(draft.id, { attempts, ...(sending ? { sent: sending } : {}) });
          const choice = draft.choice!;
          const wineId =
            draft.wineId ??
            (choice.kind === "existing"
              ? choice.wine.id
              : (await createWine(api, choice.wine, current)).id);
          ensureCurrent(draft);
          store.update(draft.id, { wineId });
          // on the device before it goes; a device that cannot does not hold it up: its key adds once
          await kept?.written();
          ensureCurrent(draft);
          const imageId = photoIdOf(draft.result);
          const saved = sending
            ? await addBottles(
                api,
                {
                  wineId,
                  year: draft.year,
                  quantity: sending.quantity,
                  locationId: sending.place?.spot.locationId ?? null,
                  slot: sending.place
                    ? { row: sending.place.spot.row, col: sending.place.spot.col }
                    : null,
                  priceCents: sending.priceCents,
                  purchasedAt: sending.purchasedAt,
                  imageId,
                  idempotencyKey: draft.key,
                },
                current,
              ).catch((error: unknown) => {
                // the spot was taken, or its place is gone: this try added nothing (spotRefused), so the next save
                // sends what is chosen then: that place is let go
                if (placeRefused(error)) store.update(draft.id, { sent: null, place: undefined });
                throw error;
              })
            : await addBottle(
                api,
                { wineId, year: draft.year, imageId, idempotencyKey: draft.key },
                current,
              );
          announce(draft, generation);
          return { saved, ...(sending?.place ? { placed: sending.place } : {}) };
        },
      ),

    place: (spot, label) =>
      step(
        "placing",
        (d) => Boolean(d.saved?.bottleIds[0]),
        async (draft) => {
          const generation = api.generation();
          await moveBottle(api, draft.saved!.bottleIds[0]!, spot, meantFor(draft));
          // Also when the scan was left meanwhile (Done during a slow move): the cellar is told directly.
          announce(draft, generation);
          return { placed: { spot, label } };
        },
      ),

    async leave() {
      if (uncertain(store.get()) || filledIn(store.get())) return true;
      await end(); // a photo still being taken or prepared is not used
      return false;
    },

    discard: end,

    kept: async () => (!kept || store.get() ? { status: "none" } : kept.look()),
    told: async () => kept?.told(),
    // one at a time: a second tap gets what the first one gets
    open: () => (opening ??= openKept().finally(() => (opening = null))),
    discardKept: async () => kept?.discard(),

    async householdGone(householdId) {
      if (store.get()?.householdId === householdId) await end();
      await kept?.forget(householdId).catch(() => undefined);
    },

    async scopeChanged(userId, householdId) {
      const draft = store.get();
      const otherPerson = draft !== null && draft.userId !== userId;
      const otherHousehold =
        draft !== null &&
        householdId !== undefined &&
        deps.currentHousehold !== undefined &&
        draft.householdId !== householdId;
      if (!draft || (!otherPerson && !otherHousehold)) {
        // No draft of anyone else; a photo still being taken checks the person and household itself (`start`).
        if (!draft) await kept?.tidy();
        return false;
      }
      preparing += 1;
      if (!otherPerson) kept?.leave();
      store.clear();
      await files.forget(draft.photo);
      await kept?.written(); // off the device too
      await kept?.tidy();
      return true;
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
