import type {
  AddBottlesResult,
  AiSharePeriod,
  DraftFields,
  ScanResult,
  Slot,
  WineSummary,
} from "@cellr/domain";
import type { Spot } from "../api/bottles";
import type { LocalPhoto } from "../api/scan";
import { AUTO_PLACE, type LostPlace, type PlaceChoice } from "./batch-places";
import { isByHand } from "./by-hand";
import { EMPTY_FIELDS, type UsedRecord } from "./review";
import type { WineChoice } from "./store";

/**
 * What a batch scan holds (scan/batch.ts has the rules). A field added to a photo here must also be said in
 * scan/batch-format.ts, which keeps it on the device: leaving it out does not compile.
 */

/** Where a photo is in its reading. */
export type ReadState =
  /** Taken, waiting for its turn. */
  | "waiting"
  | "reading"
  /** Answered: `result` holds what the label says (possibly unread, e.g. not a label). */
  | "read"
  /** Not read, and certainly not paid for: `readError` says why. */
  | "failed"
  /** Not sent: no consent to send label photos to the AI. */
  | "consent"
  /** Not read: the hourly allowance or the AI budget stopped the batch. */
  | "paused"
  /** Sent, but the answer was lost: it is asked from the batch, never read again. */
  | "lost";

/** How long this launch has been running (ms): changing the phone's clock does not change it. */
export const sinceLaunch = (): number => Math.round(performance.now());

export interface BatchItem {
  /** A uuid: the photo's `sessionItem` and its bottle's idempotency key, for life. */
  key: string;
  /** "Photo 3": its place in the batch, for the person. */
  n: number;
  /** The upload copy, while the photo may still be read; null once it was deleted. */
  photo: LocalPhoto | null;
  /** The server's batch this photo was last sent in: a lost answer is asked there. Null: not sent in one. */
  sentIn: string | null;
  /** When its answer was lost, for the second look (`check`): by `sinceLaunch`, so it says nothing in another launch. */
  lostAt: number | null;
  /** The small copy, for the list. */
  thumbUri: string | null;
  read: ReadState;
  result: ScanResult | null;
  readError: unknown;
  /** The wine this bottle is. Null: not chosen (yet). */
  choice: WineChoice | null;
  /** The new wine's fields, editable (scan/review.ts). */
  fields: DraftFields;
  /** The external source's record the person used for the new wine (scan/review.ts); null: none. */
  record: UsedRecord | null;
  editingNew: boolean;
  year: number | null;
  /**
   * The vintage is decided: a year, or non-vintage, as the label says it or the person set it. A missing year is never
   * guessed: such a photo is not saved until the person gives one (or says NV), as in the single scan.
   */
  vintageSet: boolean;
  /** How many bottles this photo stands for by itself: 1 to MAX_BOTTLES_PER_ADD. */
  quantity: number;
  /** Per bottle, in the household's currency; null when not given. */
  priceCents: number | null;
  /** A calendar day (YYYY-MM-DD), or null. */
  purchasedAt: string | null;
  /**
   * The count, price or date is being typed and does not read yet (features/add/details.ts): the photo is not saved
   * until it does, so nothing is saved with values the person is still changing.
   */
  detailsHeld: boolean;
  /** Where its bottles go: the app's proposal (auto), a place, a spot, or none (scan/batch-places.ts). */
  place: PlaceChoice;
  /** The person looked at it and said it is right ("Confirm"): it is added even when the reading was unsure. */
  confirmed: boolean;
  /** Its bottles placed after the add (`placeBottle`), by bottle id. */
  moves: Record<string, BottleMove>;
  /**
   * The new wine created for this photo by a try to add it (`POST /wines`), whether or not that add went through: from
   * then on the photo is that wine, which cannot be renamed or swapped here, so no second wine is ever left behind.
   */
  createdWine: WineSummary | null;
  /** The key of the earlier photo whose wine and year this one follows ("the same wine twice"). */
  mergedInto: string | null;
  /** Left out by the person: not saved. A photo that may have been added is only ever put aside (`setAside`). */
  dropped: boolean;
  /**
   * It may have been added, and the server now refuses it in a way trying again will not change (404, 422, a 409; not
   * "spot taken", nor a place that is gone, after which its key is asked for): whether the first try added it cannot be told here. Not ready; looked up in the cellar, then put
   * aside.
   */
  unclear: boolean;
  saving: boolean;
  saved: AddBottlesResult | null;
  saveAttempts: number;
  /** A save of it was sent and its answer lost: it may be in the cellar. Frozen until a retry tells. */
  mayHaveSaved: boolean;
  /**
   * When the last try to add it that got no answer ended here (by `sinceLaunch`, so not kept): for a while after that the
   * server may still be busy with it. Absent: no such try.
   */
  addLostAt?: number | null;
  /** What the last save of it sent: sent again unchanged while that save may have gone through. */
  sent: SentAdd | null;
  saveError: unknown;
}

/** The add a save of a photo sent (with its key and its photo's image). */
export interface SentAdd {
  wineId: string;
  year: number | null;
  quantity: number;
  priceCents: number | null;
  purchasedAt: string | null;
  locationId: string | null;
  /** The first bottle's spot, when one was planned. */
  slot: Slot | null;
}

/** A bottle placed after its add: on its way, placed (on `spot`, or none), or failed (`error`). */
export type BottleMove =
  | { status: "moving"; spot: Spot | null }
  | { status: "placed"; spot: Spot | null }
  | { status: "failed"; spot: Spot | null; error: unknown };

/** Why the batch sends no more photos until the person taps. */
export type BatchStop =
  | { reason: "limit"; until: number | null }
  /**
   * The AI is used up: this person's own (`share`: for the day or the month) or, without it, everybody's. `since`: when
   * that was said (ms), so that the next day does not say it still (`stopOver`). Null: not known.
   */
  | { reason: "budget"; share: AiSharePeriod | null; since: number | null }
  | { reason: "consent" }
  /** The app was closed with photos not read yet, and the batch was opened again (scan/batch-kept.ts). */
  | { reason: "resumed" }
  /** This household may not scan a batch (the server refused the batch). */
  | { reason: "refused" }
  /** The household's label photos are full (STORAGE_FULL): no photo can be kept, so none is read. */
  | { reason: "storage" }
  /** The device could not note that a photo is being read (it is full), so it was not sent (scan/batch-kept.ts). */
  | { reason: "device" }
  /** The batch could not be started, or an answer was lost: the connection, probably. */
  | { reason: "unreached" }
  /** The server answered, but not which photos of a batch opened again have their bottles in: none is read before that. */
  | { reason: "unchecked" };

/**
 * Whether what stopped the batch has passed by now, so that reading can be tried again: the hour's allowance at its time,
 * the AI on another UTC day (the month's in another month), as the server counts them. The person still taps.
 */
export function stopOver(stop: BatchStop, now: number): boolean {
  if (stop.reason === "limit") return stop.until !== null && now >= stop.until;
  if (stop.reason !== "budget" || stop.since === null) return false;
  const length = stop.share === "month" ? "2026-12".length : "2026-12-31".length;
  const period = (at: number) => new Date(at).toISOString().slice(0, length);
  return period(now) > period(stop.since);
}

/**
 * Whether the server refused to go on with a batch it had begun: photos of it were sent already. The app starts one of the
 * server's batches for every so many photos, and any of them can be refused. What was read stays, and can be added.
 */
export const refusedHalfway = ({ stop, items }: Pick<Batch, "stop" | "items">): boolean =>
  stop?.reason === "refused" &&
  items.some((i) => i.sentIn !== null || (i.result !== null && !isByHand(i.result)));

/**
 * The most photos a batch holds here. The server's own batches hold `SCAN_BATCH_LIMIT`: the app fills one after another
 * (scan/batch.ts).
 */
export const BATCH_LIMIT = 150;

export interface Batch {
  id: number;
  userId: string;
  /** The household active when it began: its bottles go there or nowhere. Null only without a household to bind. */
  householdId: string | null;
  /** The server's batch: undefined while not started, null when this server keeps no batches. */
  sessionId: string | null | undefined;
  items: BatchItem[];
  /** The last photo number given out. */
  counter: number;
  /** At most this many photos (not left out) at a time. */
  limit: number;
  stop: BatchStop | null;
  /** Whether it is on this iPhone too, so that it outlives the app. Null: not tried yet. */
  kept: boolean | null;
  saving: boolean;
  /**
   * Photos on their way into it: taken (or being taken in the viewfinder), their copies not made yet. While there are
   * any, it is neither added nor ended: that would lose them. Each arrives or fails within a while (`Camera.take`).
   */
  preparing: number;
  /**
   * Places and spots the server refused as gone while adding, so that places read before that never bring them back.
   * Not kept on the device: a batch opened again reads the places anew.
   */
  lost?: readonly LostPlace[];
}

/** A photo just taken: waiting to be read, nothing decided. */
export const newItem = (key: string, n: number, photo: LocalPhoto): BatchItem => ({
  key,
  n,
  photo,
  sentIn: null,
  lostAt: null,
  thumbUri: photo.thumbUri,
  read: "waiting",
  result: null,
  readError: null,
  choice: null,
  fields: EMPTY_FIELDS,
  record: null,
  editingNew: false,
  year: null,
  vintageSet: false,
  quantity: 1,
  priceCents: null,
  purchasedAt: null,
  detailsHeld: false,
  place: AUTO_PLACE,
  confirmed: false,
  moves: {},
  createdWine: null,
  mergedInto: null,
  dropped: false,
  unclear: false,
  saving: false,
  saved: null,
  saveAttempts: 0,
  mayHaveSaved: false,
  sent: null,
  saveError: null,
});
