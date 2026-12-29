import { newItem, type Batch, type BatchItem } from "./batch-item";
import type { BatchKeep, Gone } from "./batch-keep";
import { createKeptBatches, type Someone } from "./batch-kept";
import type { ScanDraft, ScanStore } from "./store";

/**
 * ONE SCAN THAT IS NOT SAVED YET, KEPT ON THE DEVICE so that it outlives the app (docs/mobile/KEPT-BATCH.md, "One scan"):
 * to the store of a batch (scan/batch-keep.ts, scan/batch-kept.ts) it is a batch of one photo, in a folder and with a
 * Keychain item of its own. How it is sealed, written whole, aged, wiped and read back in another version is that store's.
 * Here is only what a scan is called there, and back.
 *
 * - WHAT IS KEPT IS THE DRAFT IN MEMORY (scan/store.ts): when it is saved, goes to the wishlist, is discarded or is
 *   another person's, the kept one goes too.
 * - NO SECOND READING BY ITSELF: a photo that was being read is one whose answer is lost (`readUncertain`). A single scan
 *   has no scan session, so the server cannot be asked for that answer: reading it again is the person's to confirm, and
 *   filling the wine in costs nothing.
 * - NO SECOND ADD: a save that was tried keeps its key and what it sent. It is asked about by its key first
 *   (scan/flow.ts, `unasked`).
 * - ANOTHER HOUSEHOLD active: never shown there. It waits for its own household; a new scan takes its place.
 */

/** When it has to go before it was finished, as the app says it. Null: there is nothing to say. */
export const goneText = (why: Gone): "old" | "unreadable" => (why === "old" ? "old" : "unreadable");

/** The draft as the batch store has it. Null: there is nothing left to do in it. */
function itemOf(draft: ScanDraft): BatchItem | null {
  if (draft.saved || draft.wished) return null;
  const { place, bottles, sent } = draft;
  const read = (): BatchItem["read"] => {
    if (draft.result) return "read";
    if (draft.readUncertain) return "lost";
    if (draft.busy === "reading") return draft.posting ? "reading" : "waiting";
    if (draft.consentNeeded) return "consent";
    return draft.error ? "failed" : "waiting";
  };
  return {
    ...newItem(draft.key, 1, draft.photo),
    photo: draft.photo.uri ? draft.photo : null,
    read: read(),
    result: draft.result,
    readError: draft.result ? null : draft.error,
    choice: draft.choice,
    fields: draft.fields,
    record: draft.record,
    editingNew: draft.editingNew,
    year: draft.year,
    vintageSet: draft.vintageSet === true,
    quantity: bottles?.quantity ?? 1,
    priceCents: bottles?.priceCents ?? null,
    purchasedAt: bottles?.purchasedAt ?? null,
    place:
      place === undefined
        ? { kind: "auto" }
        : place === null
          ? { kind: "none" }
          : {
              kind: "spot",
              locationId: place.spot.locationId,
              label: place.label,
              row: place.spot.row,
              col: place.spot.col,
            },
    saveAttempts: draft.attempts,
    mayHaveSaved: draft.attempts > 0,
    sent: sent && {
      // "": not known (any more), as when another wine was chosen since
      wineId: draft.wineId ?? "",
      year: draft.year,
      quantity: sent.quantity,
      priceCents: sent.priceCents,
      purchasedAt: sent.purchasedAt,
      locationId: sent.place?.spot.locationId ?? null,
      slot: sent.place && { row: sent.place.spot.row, col: sent.place.spot.col },
    },
    saveError: draft.attempts > 0 ? draft.error : null,
  };
}

/** The kept photo as a draft again. Nothing of it is under way. */
function draftOf(item: BatchItem, { userId, householdId }: Batch): Omit<ScanDraft, "id"> {
  const { place, sent, result } = item;
  const label = "label" in place ? place.label : "";
  const tried = item.mayHaveSaved || item.saveAttempts > 0;
  return {
    userId,
    householdId,
    photo: item.photo ?? { uri: "", width: 1, height: 1, thumbUri: item.thumbUri },
    result,
    readUncertain: !result && item.read === "lost",
    consentNeeded: !result && item.read === "consent",
    choice: item.choice,
    fields: item.fields,
    record: item.record,
    editingNew: item.editingNew,
    year: item.year,
    vintageSet: item.vintageSet,
    key: item.key,
    wineId: sent?.wineId || null,
    saved: null,
    attempts: tried ? Math.max(1, item.saveAttempts) : 0,
    sent: sent && {
      quantity: sent.quantity,
      priceCents: sent.priceCents,
      purchasedAt: sent.purchasedAt,
      place:
        sent.locationId && sent.slot
          ? { spot: { locationId: sent.locationId, ...sent.slot }, label }
          : null,
    },
    placed: null,
    bottles: {
      quantity: item.quantity,
      priceCents: item.priceCents,
      purchasedAt: item.purchasedAt,
    },
    place:
      place.kind === "none"
        ? null
        : place.kind === "spot"
          ? {
              spot: { locationId: place.locationId, row: place.row, col: place.col },
              label: place.label,
            }
          : undefined,
    busy: null,
    // why it is not read: what was said then, or that the app was closed (`interrupted`)
    error: tried ? item.saveError : result ? null : item.readError,
    interrupted: !result && !item.readError && item.read !== "consent",
    unasked: tried,
  };
}

/**
 * The store for one scan: a new scan takes the place of what is left of one that had to go, or that waits for another
 * household. A newer app's stays, and then the new one is not kept.
 */
export function oneScanKeep(keep: BatchKeep): BatchKeep {
  let clears = 0;
  return {
    ...keep,
    async begin(owner, startedAt, head) {
      const asked = clears;
      const found = await keep.look({
        userId: owner.userId,
        household: { id: owner.householdId },
      });
      if (clears !== asked) return null; // wiped meanwhile
      if (found.status === "gone") await keep.told(owner.userId);
      if (found.status === "household" && found.photos !== null) await keep.clear();
      return clears === asked ? keep.begin(owner, startedAt, head) : null;
    },
    clear() {
      clears += 1;
      return keep.clear();
    },
  };
}

export type KeptScans = ReturnType<typeof createKeptScans>;

export function createKeptScans(deps: {
  /** Made by `oneScanKeep`: the same one a wipe clears. */
  keep: BatchKeep;
  store: ScanStore;
  readFile: (uri: string) => Promise<Uint8Array>;
  /** Puts a picture where the screen can show it and the upload can read it, and answers where. */
  show: (name: string, bytes: Uint8Array) => Promise<string>;
  who: () => Someone | null;
  now?: () => number;
  running?: () => number;
  later?: (run: () => void, ms: number) => void;
}) {
  const { store } = deps;
  // one and the same batch for a draft, so that only a change is written
  const views = new WeakMap<ScanDraft, Batch>();
  const view = (): Batch | null => {
    const draft = store.get();
    const item = draft && itemOf(draft);
    if (!draft || !item) return null;
    const known = views.get(draft);
    if (known) return known;
    const batch: Batch = {
      id: draft.id,
      userId: draft.userId,
      householdId: draft.householdId,
      // no scan session: whatever was being read may have been read
      sessionId: null,
      items: [item],
      counter: 1,
      limit: 1,
      stop: null,
      kept: null,
      saving: draft.busy === "saving",
      preparing: 0,
    };
    views.set(draft, batch);
    return batch;
  };
  const kept = createKeptBatches({
    keep: deps.keep,
    store: {
      get: view,
      set(batch) {
        const item = batch?.items[0];
        if (batch && item) store.start(draftOf(item, batch), batch.id);
      },
      subscribe: store.subscribe,
      // what the store says of a batch (`kept`) a scan has no words for
      update: () => false,
    },
    readFile: deps.readFile,
    // its working file is on the screen: it goes with the draft (scan/flow.ts)
    forgetFile: async () => undefined,
    show: deps.show,
    whole: (key, full) => deps.show(`${key}.full`, full),
    who: deps.who,
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.running ? { running: deps.running } : {}),
    ...(deps.later ? { later: deps.later } : {}),
  });
  return {
    look: kept.look,
    told: kept.told,
    tidy: kept.tidy,
    leave: kept.leave,
    discard: kept.discard,
    written: kept.written,
    beforeReading: kept.beforeReading,
    /** Makes it the draft again. Null: there is none, or it could not be read (then `damaged`, and it is gone). */
    async open(): Promise<{ damaged: number; adopt: () => boolean; files: string[] } | null> {
      const opened = await kept.open(store.reserve());
      if (!opened) return null;
      const { batch, damaged, adopt } = opened;
      const files = batch.items.flatMap((item) =>
        [item.photo?.uri, item.thumbUri].filter((uri): uri is string => typeof uri === "string"),
      );
      return { damaged, files, adopt: () => batch.items.length > 0 && adopt() };
    },
    /** Deletes the one of this household, which this person left or deleted. */
    async forget(householdId: string): Promise<void> {
      const left = await kept.left(householdId);
      if (left) await kept.abandon(householdId, left.startedAt);
    },
  };
}
