import {
  existingWineOrigins,
  MAX_BOTTLES_PER_ADD,
  normalizeText,
  saysWhichWine,
  type RateLimitInfo,
  type ScanResult,
} from "@cellr/domain";
import { limitOf as limitOfError, storageFullOf } from "@/lib/api";

/**
 * THE BATCH QUEUE: photos of different wines, each read on its own (one label per photo, one paid reading per
 * photo, never one per bottle), two at a time, while the person goes on taking the next. Plain TypeScript, no
 * React, so every rule below is tested on its own (queue.test.ts):
 *
 * - An item is only ever read by one request at a time: it is marked "reading" before the request goes out,
 *   and only a "waiting" item is picked up.
 * - Every reading carries the item's run number. An answer is applied only to the same item, still reading,
 *   in the same run: a removed item never comes back, and a late answer never overwrites a newer retry.
 * - A retry is explicit (it is a paid reading) and only for the one item asked.
 * - When the scan limit or the platform budget says stop, nothing more is sent: the photos still waiting are
 *   paused (nothing was charged for them) until the person resumes.
 * - The same photo added twice is held with a warning, not read again, until the person says otherwise.
 * - Local previews are let go as soon as they are not needed (a read photo shows its stored thumbnail).
 *
 * Since "Scanner 2.0" the batch is a collection-import workspace, and the queue also holds what the person decided
 * about each photo:
 *
 * - `quantity`: how many bottles THIS photo stands for by itself (1 unless the person says more).
 * - `reviewed`: the person approved the item from the overview without opening it. Only the person sets it
 *   (`approve`), and only for an item that needs no decision (`canApproveInline`); a new reading clears it.
 * - `merged`: the person said this photo is more bottles of an earlier one. It can be taken apart again
 *   (`unmerge`) until that item is added. The queue never merges by itself.
 * - `added` / `addError`: what became of the add. A failed add leaves the item exactly where it was, so a batch
 *   that was added only in part is safe to send again (each item carries one `addKey` for the server, for life).
 * - `snapshot` / `restore`: the whole batch as plain data, so a closed tab is picked up where it was left. A
 *   restored queue never sends a photo by itself (see `restore`).
 *
 * COUNTING BOTTLES. Every bottle in the batch belongs to exactly one photo, and no operation moves a bottle from
 * one photo to another:
 *
 * - `item.quantity` is only ever the photo's OWN bottles. Merging and taking apart never change any `quantity`.
 * - What a row shows, and what is ADDED for it, is `bottlesOf(items, item)`: its own bottles plus those of every
 *   photo merged into it, however deep. Never add `item.quantity` for an item: that loses the merged bottles.
 * - So merging and taking apart cannot make a bottle appear or disappear, whatever was edited in between: the sum
 *   of the own quantities of the photos that count is, at every moment, the sum of `bottlesOf` over the rows.
 * - A row never stands for more than one add holds (`MAX_BOTTLES_PER_ADD`): a merge or a change of quantity that
 *   would go over it is refused, not clipped.
 * - A merged photo is frozen: its own quantity cannot be changed, and it cannot be left out or removed; take it
 *   apart first. It is counted in the row it was merged into, and only there.
 * - A merged photo's row is always still there to count it: when that row is left out, removed or read again, the
 *   photos merged into it come back as rows of their own (unapproved) instead of silently losing their bottles.
 *   Once that row is ADDED, its merged photos were added with it and stay merged for good.
 */

/** At most this many photos are read at the same time. */
export const AT_ONCE = 2;
/** At most this many photos in one batch: well inside the hourly scan limit (200), so a batch can finish. */
export const BATCH_LIMIT = 20;

export type QueueStatus =
  | "waiting"
  | "reading"
  | "ready"
  | "failed"
  /** Not sent: the scan limit or budget stopped the batch. Resumed only when the person asks. */
  | "paused"
  /** The same photo as an earlier one: not read unless the person says so. */
  | "held"
  | "done"
  | "skipped"
  /** More bottles of an earlier photo's wine, the person said: counted there, not added on its own. */
  | "merged";

export interface QueueItem {
  id: string;
  /** "Photo 3": its place in the batch, for the person. */
  n: number;
  /** Kept while it may still be read (or read again); let go once the item is handled. */
  file: File | null;
  /** A local preview, only until the stored photo can be shown instead. */
  preview: string | null;
  fingerprint: string | null;
  status: QueueStatus;
  result: ScanResult | null;
  error: string | null;
  /** What became of it: "Added 2 bottles of …", or that it went on the wish list. */
  outcome: string | null;
  /** The photo number this one is a copy of, when it is. */
  duplicateOf: number | null;
  /** How many readings were started for it; an answer from an older one is ignored. */
  run: number;
  /**
   * How many bottles THIS photo stands for by itself: 1 to `MAX_BOTTLES_PER_ADD`. Never includes what was merged
   * into it, and is not what is added for it: that is `bottlesOf(items, item)`.
   */
  quantity: number;
  /** The person approved it from the overview, unopened: "reviewed, not yet added". Never set by the queue. */
  reviewed: boolean;
  /** The photo number its bottles were merged into, while it is `merged`. */
  mergedInto: number | null;
  /** What was added for it, once it is `done` with bottles (null for a wish, or before). */
  added: AddedSummary | null;
  /** Why the last attempt to add it failed. The item stays as it was; cleared by the next attempt. */
  addError: string | null;
  /**
   * The idempotency key of this item's add (`POST /bottles`): made once with the item and never changed, also
   * not by a retry, a merge or a restore, so an add whose answer was lost can be sent again safely.
   */
  addKey: string;
  /** A restored item whose photo is no longer on this device: it cannot be read (again), only left out. */
  photoLost: boolean;
}

/** What an added item contributed, for the completion screen's totals. */
export interface AddedSummary {
  wineId: string;
  vintageId: string;
  /** The wine as it is shown ("Château Margaux Pavillon Rouge"). */
  wine: string;
  year: number | null;
  bottles: number;
  /** Where the placed bottles went; null when none were placed. */
  placeLabel: string | null;
  /** How many of `bottles` have no place yet. */
  unplaced: number;
  /** How many photos of the batch these bottles came from (this one and the ones merged into it). */
  photos: number;
  /**
   * What the add's answer said: `true` when the server writes the wine's profile itself (CELLR_AUTO_PROFILE),
   * `false` when it does not. Absent when not known (a recovered add, a batch kept before this was stored): then
   * the batch's profile queue treats it as `true` and pays for nothing unasked (enrichment.ts).
   */
  serverProfiles?: boolean;
  /**
   * The add's answer said the server really started writing this wine's profile (`profileWriting`): the batch
   * shows it as being written for a while. Absent: not started, or not known.
   */
  serverWriting?: boolean;
}

/** The queue as plain data (no `File`, no object URL): what is kept on the device to resume a batch. */
export type SnapshotItem = Omit<QueueItem, "file" | "preview">;
export interface QueueSnapshot {
  /**
   * 2 since a photo's `quantity` is its own bottles only. A stored version 1 (where the quantity of a photo
   * included the photos merged into it) is still read, and brought to this meaning by `parseSnapshot`; what the
   * queue writes (`snapshot`) and what `parseSnapshot` answers is always version 2.
   */
  v: 1 | 2;
  /** The last photo number given out. */
  counter: number;
  /** The scan limit or budget had stopped the batch. */
  stopped: boolean;
  items: SnapshotItem[];
}
export const SNAPSHOT_VERSION = 2;

/** Handed to `deps.describe` for a restored item whose photo is gone, so the screen can word it. */
export class PhotoLostError extends Error {
  constructor() {
    super("The photo is no longer on this device.");
    this.name = "PhotoLostError";
  }
}

/** Which photo of the batch a reading is for: the same for every reading of that photo, also after a restore. */
export interface ReadItem {
  id: string;
  n: number;
  /** The item's stable key (see `QueueItem.addKey`): lets the server count distinct photos of a bulk session. */
  addKey: string;
}

export interface QueueDeps {
  read: (file: File, item: ReadItem) => Promise<ScanResult>;
  describe: (error: unknown) => string;
  preview?: (file: File) => string;
  revoke?: (url: string) => void;
  fingerprint?: (file: File) => Promise<string | null>;
  id?: () => string;
  /** Makes an item's `addKey` (a UUID). */
  key?: () => string;
  /**
   * The per-person hourly limit an error was refused by, or null for any other error. A photo refused by such a
   * limit is not failed: it waits (paused, its photo kept), and so does the rest of the batch.
   */
  limitOf?: (error: unknown) => RateLimitInfo | null;
  /**
   * True when an error says the household's photos are full. That photo fails with the reason, and the rest of the
   * batch waits (paused, photos kept): no next photo would be kept either.
   */
  storageFull?: (error: unknown) => boolean;
  /** The clock (ms), for when the batch may go on. */
  now?: () => number;
}

/**
 * The scan said "stop sending": the household's scan limit, the platform's AI budget, or the person has not allowed
 * the AI to read labels (nothing was sent; the photos that wait are kept, paused, until they resume).
 */
export const stopsPaidReading = (r: ScanResult) =>
  r.outcome === "unread" &&
  (r.reason === "limit" || r.reason === "budget" || r.reason === "consent");

/** A read that can be tried again by asking the model once more (a paid reading, so only when asked). */
export const canReadAgain = (item: QueueItem) =>
  item.file !== null &&
  (item.status === "failed" ||
    (item.status === "ready" &&
      item.result?.outcome === "unread" &&
      (item.result.reason === "ai-down" ||
        item.result.reason === "limit" ||
        item.result.reason === "budget" ||
        item.result.reason === "consent")));

/**
 * The label names another producer, name or kind than the wine it matched. Decided by the same domain function as
 * the review screen (`reliable` in scan-review.tsx), so the overview and the review can never disagree about it.
 */
export function labelContradicts(r: ScanResult): boolean {
  const match = r.outcome === "found" ? r.matches[0]?.wine : undefined;
  if (!match) return false;
  const origins = existingWineOrigins(match, r.facts, {
    remembered: r.remembered,
    fromText: r.fromText,
  });
  return (["producer", "name", "type"] as const).some((f) => origins[f].conflict !== undefined);
}

/** What a read photo still needs from the person before it can be added with confidence. */
export function needsAttention(item: QueueItem): boolean {
  if (item.status === "paused" || item.status === "held") return true;
  if (item.status !== "ready" || !item.result) return false;
  const r = item.result;
  if (r.outcome === "unread" || r.outcome === "choose") return true;
  if (r.facts && Object.values(r.facts.confidence).includes("low")) return true;
  // A new wine, but its producer or its name was not read: not simply "new".
  if (r.outcome === "new" && r.facts && !saysWhichWine(r.facts)) return true;
  // The wine found is not the one the label names: the review will not choose it either.
  return labelContradicts(r);
}

/**
 * A reading that needs no decision: exactly one wine found, nothing hard to read, a vintage that is decided (a
 * year, or non-vintage: a missing year is never guessed), and a label that does not contradict the wine. An
 * answer remembered from an earlier confirmation, or found by the label's printed text, qualifies like any other.
 */
export function resultApprovable(r: ScanResult): boolean {
  if (r.outcome !== "found" || r.matches.length !== 1 || !r.facts) return false;
  if (Object.values(r.facts.confidence).includes("low")) return false;
  if (typeof r.facts.year !== "number" && !r.facts.nonVintage) return false;
  return !labelContradicts(r);
}

/** The person may approve this item from the overview, without opening it. */
export const canApproveInline = (item: QueueItem): boolean =>
  item.status === "ready" && item.result !== null && resultApprovable(item.result);

/**
 * The photo itself is still needed: it has no answer yet, or its answer can be asked again. Until then it is
 * kept on the device with the batch (session-store.ts); after that only the server's stored photo is used.
 */
export const keepsPhoto = (item: QueueItem): boolean =>
  item.file !== null &&
  (item.status === "waiting" ||
    item.status === "reading" ||
    item.status === "paused" ||
    item.status === "held" ||
    canReadAgain(item));

/**
 * The coarse groups the first batch tray shows. Failed and merged photos count as left out here; the overview's
 * separate numbers are `overview()`.
 */
export type Bucket = "processing" | "ready" | "attention" | "reviewed" | "added" | "skipped";
export function bucketOf(item: QueueItem): Bucket {
  if (item.status === "waiting" || item.status === "reading") return "processing";
  if (item.status === "done") return "added";
  if (item.status === "skipped" || item.status === "failed" || item.status === "merged")
    return "skipped";
  if (needsAttention(item)) return "attention";
  return item.reviewed ? "reviewed" : "ready";
}

/** Nothing is left to do for it: added, left out, merged, or failed (a failure is only read again when asked). */
const settled = (i: QueueItem) =>
  i.status === "done" || i.status === "skipped" || i.status === "merged" || i.status === "failed";

export function summarize(items: readonly QueueItem[]) {
  const count: Record<Bucket, number> = {
    processing: 0,
    ready: 0,
    attention: 0,
    reviewed: 0,
    added: 0,
    skipped: 0,
  };
  for (const i of items) count[bucketOf(i)] += 1;
  // Progress counts photos that have an answer (or were left out): not ones still waiting, paused or held.
  const read = items.filter(
    (i) =>
      i.status !== "waiting" &&
      i.status !== "reading" &&
      i.status !== "paused" &&
      i.status !== "held",
  ).length;
  return {
    total: items.length,
    ...count,
    failed: items.filter((i) => i.status === "failed").length,
    /** Every photo has an answer and nothing is left to review: the batch can be summed up. */
    finished: items.length > 0 && items.every(settled),
    progress: items.length ? read / items.length : 0,
  };
}

/** The overview's numbers. Every photo is in exactly one of them (they add up to `total`). */
export interface Overview {
  total: number;
  /** Waiting to be read, or being read. */
  processing: number;
  /** Read, confident, not yet approved or opened. */
  ready: number;
  /** Needs a decision: unread, several candidates, hard to read, a contradicting label, or a held copy. */
  attention: number;
  /** Approved by the person, not yet added. */
  reviewed: number;
  added: number;
  /** Left out, or merged into another photo. */
  skipped: number;
  /** The reading failed (it is read again only when asked). */
  failed: number;
  /** Not sent: the scan limit or budget stopped the batch, or the batch was restored. */
  paused: number;
  /** Of the photos not yet added: how many had an add that failed. */
  addFailed: number;
  /** Nothing is left to do. */
  finished: boolean;
}
export function overview(items: readonly QueueItem[]): Overview {
  const o: Overview = {
    total: items.length,
    processing: 0,
    ready: 0,
    attention: 0,
    reviewed: 0,
    added: 0,
    skipped: 0,
    failed: 0,
    paused: 0,
    addFailed: 0,
    finished: items.length > 0 && items.every(settled),
  };
  for (const i of items) {
    if (i.status === "failed") o.failed += 1;
    else if (i.status === "paused") o.paused += 1;
    else o[bucketOf(i)] += 1;
    if (i.status === "ready" && i.addError !== null) o.addFailed += 1;
  }
  return o;
}

/** What the batch added, for the completion screen. */
export interface BatchTotals {
  /** Different wines that got bottles. */
  wines: number;
  bottles: number;
  /** Where the placed bottles went, in the order they were first used. */
  destinations: { placeLabel: string; bottles: number }[];
  /** Bottles without a place yet. */
  unplaced: number;
  /** Photos those bottles came from. */
  photos: number;
  /** Photos handled without adding bottles (the wish list). */
  withoutBottles: number;
}
export function totals(items: readonly QueueItem[]): BatchTotals {
  const wines = new Set<string>();
  const places = new Map<string, number>();
  const t: BatchTotals = {
    wines: 0,
    bottles: 0,
    destinations: [],
    unplaced: 0,
    photos: 0,
    withoutBottles: 0,
  };
  for (const i of items) {
    if (i.status !== "done") continue;
    const a = i.added;
    if (!a) {
      t.withoutBottles += 1;
      continue;
    }
    wines.add(a.wineId);
    t.bottles += a.bottles;
    t.photos += a.photos;
    // Without a place to name, every bottle of it is unplaced, whatever the count says.
    const unplaced = a.placeLabel === null ? a.bottles : Math.min(a.bottles, a.unplaced);
    t.unplaced += unplaced;
    if (a.placeLabel !== null && a.bottles > unplaced)
      places.set(a.placeLabel, (places.get(a.placeLabel) ?? 0) + a.bottles - unplaced);
  }
  t.wines = wines.size;
  t.destinations = [...places].map(([placeLabel, bottles]) => ({ placeLabel, bottles }));
  return t;
}

/** How many photos an item stands for: itself and every photo merged into it (also through another). */
export function photosOf(
  items: readonly QueueItem[],
  item: QueueItem,
  seen: ReadonlySet<number> = new Set(),
): number {
  const here = new Set(seen).add(item.n);
  return items
    .filter((i) => i.status === "merged" && i.mergedInto === item.n && !here.has(i.n))
    .reduce((sum, i) => sum + photosOf(items, i, here), 1);
}

/**
 * How many bottles an item stands for: its own and those of every photo merged into it (also through another).
 * This is the number a row shows and the number that is added for it. The same walk as `photosOf`.
 */
export function bottlesOf(
  items: readonly Pick<QueueItem, "n" | "status" | "mergedInto" | "quantity">[],
  item: Pick<QueueItem, "n" | "quantity">,
  seen: ReadonlySet<number> = new Set(),
): number {
  const here = new Set(seen).add(item.n);
  return items
    .filter((i) => i.status === "merged" && i.mergedInto === item.n && !here.has(i.n))
    .reduce((sum, i) => sum + bottlesOf(items, i, here), item.quantity);
}

/** The bottles of an item that belong to the photos merged into it: what its own stepper cannot take away. */
export const mergedBottlesOf = (
  items: readonly Pick<QueueItem, "n" | "status" | "mergedInto" | "quantity">[],
  item: Pick<QueueItem, "n" | "quantity">,
): number => bottlesOf(items, item) - item.quantity;

/** Who the wine is, as far as the photo says: the wine it matched, else what was read (accents and case aside). */
export function wineKey(r: ScanResult | null): string | null {
  if (!r) return null;
  if (r.outcome === "found" && r.matches[0]) return `wine:${r.matches[0].wine.id}`;
  const f = r.facts;
  if (!f || (!f.producer && !f.name)) return null;
  return `read:${normalizeText(`${f.producer ?? ""} ${f.name ?? ""}`)}|${f.nonVintage ? "nv" : (f.year ?? "")}`;
}

/** An earlier photo in this batch of what reads as the same wine: more bottles of it, if the person says so. */
export function sameWineAs(items: readonly QueueItem[], item: QueueItem): number | null {
  return sameWine(items, item)?.n ?? null;
}

/**
 * The same, with what the screen needs to offer a merge: the earlier item, and whether it is already added (then
 * these are simply more bottles to add; nothing can be merged into it any more). Skipped and merged photos are
 * passed over.
 */
export function sameWine(
  items: readonly QueueItem[],
  item: QueueItem,
): { n: number; id: string; added: boolean } | null {
  const key = wineKey(item.result);
  if (!key) return null;
  const earlier = items.find(
    (i) =>
      i.n < item.n && i.status !== "skipped" && i.status !== "merged" && wineKey(i.result) === key,
  );
  return earlier ? { n: earlier.n, id: earlier.id, added: earlier.status === "done" } : null;
}

/** A fingerprint of the photo's bytes, to notice the very same photo added twice. */
export async function sha256(file: File): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

const STATUSES: readonly QueueStatus[] = [
  "waiting",
  "reading",
  "ready",
  "failed",
  "paused",
  "held",
  "done",
  "skipped",
  "merged",
];
const OUTCOMES: readonly string[] = ["found", "choose", "new", "unread"];
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown, min: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min;
const textOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";
const validQuantity = (v: unknown): v is number => isCount(v, 1) && v <= MAX_BOTTLES_PER_ADD;

/** A stored reading is trusted as the server sent it; only what the queue itself relies on is checked. */
function parseResult(v: unknown): ScanResult | null {
  if (!isObject(v) || !isObject(v.image) || typeof v.image.id !== "string") return null;
  if (typeof v.outcome !== "string" || !OUTCOMES.includes(v.outcome)) return null;
  if (!Array.isArray(v.matches)) return null;
  if (!v.matches.every((m) => isObject(m) && isObject(m.wine) && typeof m.wine.id === "string"))
    return null;
  if (v.facts !== null && !(isObject(v.facts) && isObject(v.facts.confidence))) return null;
  return v as unknown as ScanResult;
}

function parseAdded(v: unknown): AddedSummary | null {
  if (!isObject(v)) return null;
  const {
    wineId,
    vintageId,
    wine,
    year,
    bottles,
    placeLabel,
    unplaced,
    photos,
    serverProfiles,
    serverWriting,
  } = v;
  if (typeof wineId !== "string" || typeof vintageId !== "string" || typeof wine !== "string")
    return null;
  if (year !== null && typeof year !== "number") return null;
  if (!isCount(bottles, 0) || !isCount(unplaced, 0) || !isCount(photos, 0)) return null;
  if (!textOrNull(placeLabel)) return null;
  const summary: AddedSummary = {
    wineId,
    vintageId,
    wine,
    year,
    bottles,
    placeLabel,
    unplaced,
    photos,
  };
  // anything but a stored true or false is "not known" (treated as true by the profile queue)
  if (typeof serverProfiles === "boolean") summary.serverProfiles = serverProfiles;
  if (serverWriting === true) summary.serverWriting = true;
  return summary;
}

function parseItem(v: unknown): SnapshotItem | null {
  if (!isObject(v)) return null;
  if (typeof v.id !== "string" || v.id === "" || !isCount(v.n, 1) || !isCount(v.run, 0))
    return null;
  const status = STATUSES.find((s) => s === v.status);
  if (!status || !validQuantity(v.quantity) || typeof v.addKey !== "string" || v.addKey === "")
    return null;
  if (!textOrNull(v.fingerprint) || !textOrNull(v.error) || !textOrNull(v.outcome)) return null;
  if (!textOrNull(v.addError)) return null;
  if (v.duplicateOf !== null && !isCount(v.duplicateOf, 1)) return null;
  if (v.mergedInto !== null && !isCount(v.mergedInto, 1)) return null;
  const result = v.result === null ? null : parseResult(v.result);
  const added = v.added === null ? null : parseAdded(v.added);
  if ((v.result !== null && !result) || (v.added !== null && !added)) return null;
  // What the queue's own rules guarantee: a read, added or merged photo has its answer; a merge has its target.
  if ((status === "ready" || status === "done" || status === "merged") && !result) return null;
  if ((status === "merged") !== (v.mergedInto !== null)) return null;
  if (added && status !== "done") return null;
  return {
    id: v.id,
    n: v.n,
    fingerprint: v.fingerprint,
    status,
    result,
    error: v.error,
    outcome: v.outcome,
    duplicateOf: v.duplicateOf,
    run: v.run,
    quantity: v.quantity,
    reviewed: v.reviewed === true,
    mergedInto: v.mergedInto,
    added,
    addError: v.addError,
    addKey: v.addKey,
    photoLost: v.photoLost === true,
  };
}

/** A merged photo as a row of its own again: read, not approved, with the bottles that were always its own. */
const apart = (item: SnapshotItem): SnapshotItem => ({
  ...item,
  status: "ready",
  mergedInto: null,
  reviewed: false,
});

/**
 * Brings a stored batch's merges and quantities to what the queue itself guarantees, without ever counting a
 * bottle twice or hiding one:
 *
 * 1. A merged photo whose row is not there to count it (gone, left out, not read, or a circle of merges) comes
 *    back as a row of its own.
 * 2. VERSION 1 stored for every photo its bottles INCLUDING the photos merged into it. Its own bottles are that
 *    number minus what its merged photos stood for. When that is not at least one (the person had lowered the
 *    total by hand after merging, so the stored numbers no longer say whose bottles are whose), the merge is
 *    taken apart instead: the row keeps the number it showed, and its merged photos come back as unapproved rows
 *    with their own number, for the person to decide. Nothing is added for them unseen. (For a row already ADDED
 *    nothing is taken apart: its merged photos were added with it, and its numbers are those of `added`.)
 * 3. A row that would stand for more than one add holds has its merges taken apart.
 */
function settleMerges(stored: SnapshotItem[], version: 1 | 2): SnapshotItem[] {
  let list = stored;
  const free = (loose: (i: SnapshotItem, at: Map<number, SnapshotItem>) => boolean) => {
    for (;;) {
      const at = new Map(list.map((i) => [i.n, i]));
      const ns = new Set(list.filter((i) => i.status === "merged" && loose(i, at)).map((i) => i.n));
      if (ns.size === 0) return;
      list = list.map((i) => (ns.has(i.n) ? apart(i) : i));
    }
  };
  const counts = (i: SnapshotItem | undefined) =>
    i !== undefined && (i.status === "ready" || i.status === "done" || i.status === "merged");
  const circular = (i: SnapshotItem, at: Map<number, SnapshotItem>) => {
    const seen = new Set<number>();
    for (let now: SnapshotItem | undefined = i; now?.status === "merged";) {
      if (seen.has(now.n)) return true;
      seen.add(now.n);
      now = at.get(now.mergedInto ?? -1);
    }
    return false;
  };
  // 1
  free((i, at) => i.mergedInto === i.n || !counts(at.get(i.mergedInto ?? -1)));
  free(circular);
  // 2
  if (version === 1) {
    const inclusive = new Map(list.map((i) => [i.n, i.quantity]));
    const merged = (n: number) =>
      list
        .filter((i) => i.status === "merged" && i.mergedInto === n)
        .reduce((sum, i) => sum + (inclusive.get(i.n) ?? 0), 0);
    const own = new Map(list.map((i) => [i.n, i.quantity - merged(i.n)]));
    const unclear = new Set(
      list.filter((i) => (own.get(i.n) ?? 1) < 1 && i.status !== "done").map((i) => i.n),
    );
    list = list.map((i) => {
      const mine = own.get(i.n) ?? i.quantity;
      const item = { ...i, quantity: unclear.has(i.n) ? i.quantity : Math.max(1, mine) };
      return i.status === "merged" && unclear.has(i.mergedInto ?? -1) ? apart(item) : item;
    });
  }
  // 3
  for (;;) {
    const over = new Set(
      list
        .filter(
          (i) =>
            i.status !== "merged" &&
            i.status !== "done" &&
            bottlesOf(list, i) > MAX_BOTTLES_PER_ADD,
        )
        .map((i) => i.n),
    );
    if (over.size === 0) return list;
    list = list.map((i) => (i.status === "merged" && over.has(i.mergedInto ?? -1) ? apart(i) : i));
  }
}

/**
 * Reads a stored snapshot. Anything that is not a snapshot of a version this queue knows, or that breaks one of
 * the queue's own rules, is null: the scanner then starts clean instead of resuming something it does not
 * understand. A version 1 snapshot is answered as version 2 (see `settleMerges` for what that does to quantities).
 */
export function parseSnapshot(value: unknown): QueueSnapshot | null {
  try {
    if (!isObject(value) || (value.v !== 1 && value.v !== SNAPSHOT_VERSION)) return null;
    if (!isCount(value.counter, 0) || typeof value.stopped !== "boolean") return null;
    if (!Array.isArray(value.items) || value.items.length > BATCH_LIMIT) return null;
    const items: SnapshotItem[] = [];
    for (const raw of value.items) {
      const item = parseItem(raw);
      if (!item || item.n > value.counter) return null;
      if (items.some((i) => i.id === item.id || i.n === item.n || i.addKey === item.addKey))
        return null;
      items.push(item);
    }
    return {
      v: SNAPSHOT_VERSION,
      counter: value.counter,
      stopped: value.stopped,
      items: settleMerges(items, value.v),
    };
  } catch {
    return null;
  }
}

export class ScanQueue {
  private list: QueueItem[] = [];
  private listeners = new Set<() => void>();
  private busy = 0;
  private counter = 0;
  private stopped = false;
  /** When a limit stopped the batch: the moment (ms) the person can go on, if the server said. */
  private until: number | null = null;
  /** The household's photo storage stopped the batch (not kept across a reload, like `until`). */
  private full = false;
  private disposed = false;
  private gate: Promise<unknown> | null = null;
  private readonly deps: Required<QueueDeps>;

  constructor(deps: QueueDeps) {
    this.deps = {
      preview: (f) => URL.createObjectURL(f),
      revoke: (u) => URL.revokeObjectURL(u),
      fingerprint: sha256,
      id: () => crypto.randomUUID(),
      key: () => crypto.randomUUID(),
      limitOf: limitOfError,
      storageFull: storageFullOf,
      now: () => Date.now(),
      ...deps,
    };
  }

  /** Swapped in by the screen on every render, so the latest translations and API are used. */
  setDeps(deps: Pick<QueueDeps, "read" | "describe">) {
    this.deps.read = deps.read;
    this.deps.describe = deps.describe;
  }

  get items(): readonly QueueItem[] {
    return this.list;
  }
  /**
   * True while photos wait for the person to resume (the scan limit, the budget or a missing consent stopped the
   * batch, or a restore brought them back unsent). Read from the photos themselves, never from how the queue got
   * there: reading one photo again (`retry`) takes the queue out of its stop, but the others still wait, and
   * resuming must stay on offer for them.
   */
  get paused() {
    return this.list.some((i) => i.status === "paused");
  }
  /** When a per-person limit stopped the batch and the server said when it ends: that moment (ms). Else null. */
  get resumeAt() {
    return this.stopped ? this.until : null;
  }
  /** The household's photos are full: the batch stopped for that, not for a limit. */
  get storageFull() {
    return this.stopped && this.full;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.list;

  private emit() {
    for (const fn of this.listeners) fn();
  }
  private find(id: string) {
    return this.list.find((i) => i.id === id);
  }
  private patch(id: string, patch: Partial<QueueItem>) {
    this.list = this.list.map((i) => (i.id === id ? { ...i, ...patch } : i));
    this.emit();
  }
  private release(item: QueueItem) {
    if (item.preview) this.deps.revoke(item.preview);
  }
  /**
   * The photos merged into photo `n` become rows of their own again (read, not approved, with their own
   * bottles): its row is about to stop counting them. Changes `list` only; the caller emits.
   */
  private setFree(n: number) {
    this.list = this.list.map((i) =>
      i.status === "merged" && i.mergedInto === n
        ? { ...i, status: "ready" as const, mergedInto: null, reviewed: false }
        : i,
    );
  }
  /** The row that counts a merged photo: where its chain of merges ends. Undefined when it leads nowhere. */
  private rowOf(item: QueueItem): QueueItem | undefined {
    const seen = new Set<number>();
    let now: QueueItem | undefined = item;
    while (now?.status === "merged") {
      if (seen.has(now.n)) return undefined;
      seen.add(now.n);
      const into: number | null = now.mergedInto;
      now = this.list.find((i) => i.n === into);
    }
    return now;
  }

  /**
   * Photos added before this settles wait for it (they are kept, in order, and added after): the stored batch is
   * still being looked up, and a photo taken meanwhile must come after the restored ones, not instead of them.
   */
  holdUntil(settled: Promise<unknown>) {
    const gate = settled.then(
      () => undefined,
      () => undefined,
    );
    this.gate = gate;
    void gate.then(() => {
      if (this.gate === gate) this.gate = null;
    });
  }

  /** Adds photos to the end of the batch; beyond the batch limit they are refused (and said so). */
  async add(files: readonly File[]): Promise<{ added: number; refused: number }> {
    let added = 0;
    let refused = 0;
    while (this.gate) await this.gate;
    for (const file of files) {
      if (this.disposed) break;
      if (this.list.length >= BATCH_LIMIT) {
        refused += 1;
        continue;
      }
      const fingerprint = await this.deps.fingerprint(file);
      if (this.disposed) break;
      if (this.list.length >= BATCH_LIMIT) {
        refused += 1;
        continue;
      }
      const copy = fingerprint
        ? this.list.find((i) => i.fingerprint === fingerprint && i.status !== "skipped")
        : undefined;
      this.counter += 1;
      const item: QueueItem = {
        id: this.deps.id(),
        n: this.counter,
        file,
        preview: this.deps.preview(file),
        fingerprint,
        status: copy ? "held" : this.stopped ? "paused" : "waiting",
        result: null,
        error: null,
        outcome: null,
        duplicateOf: copy?.n ?? null,
        run: 0,
        quantity: 1,
        reviewed: false,
        mergedInto: null,
        added: null,
        addError: null,
        addKey: this.deps.key(),
        photoLost: false,
      };
      this.list = [...this.list, item];
      added += 1;
      this.emit();
      this.pump();
    }
    return { added, refused };
  }

  private pump() {
    while (!this.stopped && this.busy < AT_ONCE) {
      const next = this.list.find((i) => i.status === "waiting" && i.file);
      if (!next) return;
      this.start(next);
    }
  }

  private start(item: QueueItem) {
    const run = item.run + 1;
    const file = item.file!;
    this.busy += 1;
    this.patch(item.id, { status: "reading", error: null, run });
    const current = () => {
      const now = this.find(item.id);
      return now && now.status === "reading" && now.run === run ? now : null;
    };
    this.deps
      .read(file, { id: item.id, n: item.n, addKey: item.addKey })
      .then((result) => {
        const now = current();
        if (!now) return; // removed, or a newer reading has taken over
        if (result.outcome === "unread" && result.reason === "limit" && now.file) {
          // Refused by the hourly scan limit before the model was asked: nothing was read or charged, so this photo
          // waits with the others and is read on resume (its photo is still on the device).
          this.patch(item.id, { status: "paused", error: null });
          this.stop(result.limit ?? null);
          return;
        }
        if (now.preview) this.deps.revoke(now.preview);
        this.patch(item.id, { status: "ready", result, preview: null });
        if (stopsPaidReading(result)) this.stop(result.limit ?? null);
      })
      .catch((error: unknown) => {
        if (!current()) return;
        const limit = this.deps.limitOf(error);
        if (limit) {
          // Refused by an hourly limit before anything was read or charged: this photo waits with the others.
          this.patch(item.id, { status: "paused", error: null });
          this.stop(limit);
          return;
        }
        if (this.deps.storageFull(error)) {
          // Refused before anything was read or charged, and no next photo would be kept either: this one fails with
          // the reason (its photo kept, to read again), and the rest waits until the person resumes.
          this.patch(item.id, { status: "failed", error: this.deps.describe(error) });
          this.full = true;
          this.stop();
          return;
        }
        this.patch(item.id, { status: "failed", error: this.deps.describe(error) });
      })
      .finally(() => {
        this.busy -= 1;
        if (!this.disposed) this.pump();
      });
  }

  /** The limit or budget is reached: whatever has not been sent waits until the person resumes. */
  private stop(limit: RateLimitInfo | null = null) {
    this.stopped = true;
    const wait = limit?.retryAfterSeconds;
    const at = typeof wait === "number" ? this.deps.now() + wait * 1000 : null;
    // Several refusals can arrive for one stop: the latest known time wins, an unknown one never erases it.
    if (at !== null) this.until = Math.max(this.until ?? 0, at);
    this.list = this.list.map((i) => (i.status === "waiting" ? { ...i, status: "paused" } : i));
    this.emit();
  }

  /** Sends the paused photos after all (each is a paid reading). Returns how many. */
  resume(): number {
    this.stopped = false;
    this.until = null;
    this.full = false;
    const paused = this.list.filter((i) => i.status === "paused").length;
    this.list = this.list.map((i) => (i.status === "paused" ? { ...i, status: "waiting" } : i));
    this.emit();
    this.pump();
    return paused;
  }

  /** Reads this one item again, and only it. False when there is nothing to read again. */
  retry(id: string): boolean {
    const item = this.find(id);
    if (!item || !canReadAgain(item)) return false;
    this.stopped = false;
    this.until = null;
    this.full = false;
    // Photos were merged into it for the answer it had: with a new answer on its way they stand alone again.
    this.setFree(item.n);
    // The earlier answer stays until the new one replaces it (its stored photo is the thumbnail meanwhile).
    // What the person approved was that earlier answer: a new reading is looked at again.
    this.patch(id, { status: "waiting", error: null, reviewed: false, addError: null });
    this.pump();
    return true;
  }

  /** A held copy is read after all: the person says it is a different bottle. */
  readAnyway(id: string): boolean {
    const item = this.find(id);
    if (!item || item.status !== "held") return false;
    this.patch(id, { status: this.stopped ? "paused" : "waiting", duplicateOf: null });
    this.pump();
    return true;
  }

  /**
   * Takes it out of the batch. An answer still on its way is ignored when it comes. Only this photo's own bottles
   * go with it: photos merged into it come back as rows of their own.
   */
  remove(id: string) {
    const item = this.find(id);
    // A merged photo's bottles are counted in another item: take it apart first (`unmerge`).
    if (!item || item.status === "done" || item.status === "merged") return;
    this.release(item);
    this.setFree(item.n);
    this.list = this.list.filter((i) => i.id !== id);
    this.emit();
  }

  /**
   * Leaves this photo out: no bottles, nothing more sent. Only this photo's own bottles are left out: photos
   * merged into it come back as rows of their own.
   */
  skip(id: string): boolean {
    const item = this.find(id);
    if (!item || item.status === "done" || item.status === "reading") return false;
    if (item.status === "merged" || item.status === "skipped") return false;
    this.release(item);
    this.setFree(item.n);
    this.patch(id, { status: "skipped", file: null, preview: null, reviewed: false });
    return true;
  }

  /**
   * It was added (or wished for). Only once: a second call, or one for an item not ready, does nothing.
   * `added` is what the completion screen totals (leave it out when no bottles were added).
   */
  finish(id: string, outcome: string, added: AddedSummary | null = null): boolean {
    const item = this.find(id);
    if (!item || item.status !== "ready") return false;
    this.release(item);
    this.patch(id, {
      status: "done",
      outcome,
      added,
      addError: null,
      reviewed: false,
      file: null,
      preview: null,
    });
    return true;
  }

  /**
   * How many bottles this photo stands for BY ITSELF. Refused below 1, when the row (this photo and the photos
   * merged into it) would stand for more than one add holds, and once the item is added, left out or merged (a
   * merged photo's bottles are fixed: take it apart first). For the number a row shows, use `setBottles`.
   */
  setQuantity(id: string, quantity: number): boolean {
    const item = this.find(id);
    if (!item || !validQuantity(quantity)) return false;
    if (item.status === "done" || item.status === "skipped" || item.status === "merged")
      return false;
    if (quantity + mergedBottlesOf(this.list, item) > MAX_BOTTLES_PER_ADD) return false;
    if (item.quantity !== quantity) this.patch(id, { quantity });
    return true;
  }

  /**
   * The row's stepper: how many bottles this item stands for IN ALL (`bottlesOf`). Only its own bottles change;
   * the bottles of the photos merged into it are theirs. So the total cannot go below those plus one of its own
   * (to take away a merged photo's bottles, take it apart), nor above what one add holds.
   */
  setBottles(id: string, total: number): boolean {
    const item = this.find(id);
    if (!item || !validQuantity(total)) return false;
    return this.setQuantity(id, total - mergedBottlesOf(this.list, item));
  }

  /**
   * The person approves this item from the overview, without opening it. Only for a reading that needs no
   * decision (`canApproveInline`); the queue never approves anything by itself.
   */
  approve(id: string): boolean {
    const item = this.find(id);
    if (!item || !canApproveInline(item)) return false;
    if (!item.reviewed) this.patch(id, { reviewed: true });
    return true;
  }

  unapprove(id: string): boolean {
    const item = this.find(id);
    if (!item || !item.reviewed) return false;
    this.patch(id, { reviewed: false });
    return true;
  }

  /**
   * This photo is more bottles of the wine of `intoId`: it leaves the list as `merged` and its bottles (its own,
   * and those of photos merged into it earlier) are counted in that row from now on. No `quantity` changes.
   * ASK THE PERSON FIRST: two photos that read as the same wine may still be different bottles to them (another
   * vintage the label hides, another place); the queue only notices (`sameWine`), the caller asks.
   * Refused unless both are read and not yet added, read as the same wine, and the two rows together fit one add.
   */
  merge(id: string, intoId: string): boolean {
    const item = this.find(id);
    const into = this.find(intoId);
    if (!item || !into || id === intoId) return false;
    if (item.status !== "ready" || into.status !== "ready") return false;
    const key = wineKey(item.result);
    if (!key || key !== wineKey(into.result)) return false;
    if (bottlesOf(this.list, into) + bottlesOf(this.list, item) > MAX_BOTTLES_PER_ADD) return false;
    this.release(item);
    this.patch(id, {
      status: "merged",
      mergedInto: into.n,
      reviewed: false,
      addError: null,
      file: null,
      preview: null,
    });
    return true;
  }

  /**
   * Takes a merge apart: the photo is a row of its own again, with exactly the bottles that were its own (and the
   * photos merged into IT stay with it). The row it was counted in stands for that many fewer; no `quantity`
   * changes, so nothing is gained or lost whatever was edited since the merge. Also from the middle or the end of
   * a chain of merges. Refused once the row that counts it is added: its bottles were added there.
   */
  unmerge(id: string): boolean {
    const item = this.find(id);
    if (!item || item.status !== "merged") return false;
    if (this.rowOf(item)?.status === "done") return false;
    this.patch(id, { status: "ready", mergedInto: null });
    return true;
  }

  /**
   * An add is about to be sent for this item: the earlier failure is forgotten. False when there is nothing to
   * add (not read, already added, left out), so a second tap sends nothing.
   */
  beginAdd(id: string): boolean {
    const item = this.find(id);
    if (!item || item.status !== "ready") return false;
    if (item.addError !== null) this.patch(id, { addError: null });
    return true;
  }

  /**
   * The add failed. The item stays exactly as it was (approved stays approved, same quantity, same `addKey`), so
   * the rest of a batch goes on and this one can be sent again.
   */
  failAdd(id: string, message: string): boolean {
    const item = this.find(id);
    if (!item || item.status !== "ready") return false;
    this.patch(id, { addError: message });
    return true;
  }

  /** The items the person approved and that are not added yet, in batch order. */
  reviewedItems(): QueueItem[] {
    return this.list.filter((i) => i.status === "ready" && i.reviewed);
  }

  /**
   * The next photo to review one by one ("Confirm & Next"): read, not approved, in batch order after the given
   * one, then round to the start. Photos that need attention come in their place in the batch, not first or last:
   * the order on screen is the order the person took them in.
   */
  nextToReview(afterId?: string): QueueItem | undefined {
    const open = this.list.filter((i) => i.status === "ready" && !i.reviewed && i.id !== afterId);
    const after = afterId ? this.find(afterId)?.n : undefined;
    return (after === undefined ? undefined : open.find((i) => i.n > after)) ?? open[0];
  }

  /** The next photo waiting for the person to look at it, after the one just handled. */
  nextReady(afterId?: string): QueueItem | undefined {
    const ready = this.list.filter((i) => i.status === "ready" && i.id !== afterId);
    const after = afterId ? this.find(afterId)?.n : undefined;
    return (after === undefined ? undefined : ready.find((i) => i.n > after)) ?? ready[0];
  }

  /** A new batch: only once nothing is still being read. */
  clear(): boolean {
    if (this.list.some((i) => i.status === "reading")) return false;
    this.list.forEach((i) => this.release(i));
    this.list = [];
    this.counter = 0;
    this.stopped = false;
    this.full = false;
    this.emit();
    return true;
  }

  /** The batch as plain data: everything but the photos themselves and their local previews. */
  snapshot(): QueueSnapshot {
    return {
      v: SNAPSHOT_VERSION,
      counter: this.counter,
      stopped: this.stopped,
      items: this.list.map((i) => {
        const { file: _file, preview: _preview, ...rest } = i;
        void _file;
        void _preview;
        return rest;
      }),
    };
  }

  /**
   * A queue from a stored snapshot and the photos still on the device (by item id). Null when the snapshot is not
   * one this version understands: start clean. Never throws.
   *
   * Every item comes back as it was (numbers, runs, quantities, approvals, merges, add keys, the stop), except:
   *
   * - A batch stored by an earlier version, or one whose merges no longer hold together, is first brought to
   *   this queue's rules (`settleMerges`): a bottle is never counted twice, and a photo never loses its row.   *
   * - NOTHING IS SENT BY RESTORING. A photo that was waiting, or was being read when the tab went away, comes
   *   back `paused` and the queue comes back stopped: the person resumes (`resume`), as after a limit. Photos
   *   added afterwards wait with them.
   * - A reading that was interrupted is asked again on resume. If the server had already answered and only the
   *   answer was lost, that is a second paid reading of the same photo: the recognition cache only answers for
   *   photos the household CONFIRMED, never for one merely read. If the request never arrived, it is the first.
   * - A photo that still had to be read (waiting, reading, paused, held) but is no longer on the device comes back
   *   `failed` with `photoLost`: it cannot be read, only left out or removed. A failed one without its photo
   *   likewise can no longer be tried again.
   */
  static restore(
    snapshot: unknown,
    blobs: ReadonlyMap<string, File>,
    deps: QueueDeps,
  ): ScanQueue | null {
    const queue = new ScanQueue(deps);
    return queue.hydrate(snapshot, blobs) ? queue : null;
  }

  /** `restore`, into this queue: only while it has never held a photo. False (and unchanged) otherwise. */
  hydrate(snapshot: unknown, blobs: ReadonlyMap<string, File>): boolean {
    if (this.disposed || this.list.length > 0 || this.counter > 0 || this.busy > 0) return false;
    const parsed = parseSnapshot(snapshot);
    if (!parsed) return false;
    let unsent = false;
    const list = parsed.items.map((s): QueueItem => {
      const file = blobs.get(s.id) ?? null;
      const item: QueueItem = { ...s, file: null, preview: null };
      const unread =
        s.status === "waiting" ||
        s.status === "reading" ||
        s.status === "paused" ||
        s.status === "held";
      if (unread && !file)
        return {
          ...item,
          status: "failed",
          error: this.deps.describe(new PhotoLostError()),
          photoLost: true,
        };
      if (unread) {
        if (s.status !== "held") unsent = true;
        return {
          ...item,
          status: s.status === "held" ? "held" : "paused",
          file,
          preview: this.deps.preview(file!),
        };
      }
      if (s.status === "failed")
        return file
          ? { ...item, file, preview: this.deps.preview(file), photoLost: false }
          : { ...item, photoLost: true };
      // Read: the stored photo is shown. The file is only kept for an answer that can be asked again.
      if (s.status === "ready") {
        const ready = { ...item, file };
        return {
          ...ready,
          file: canReadAgain(ready) ? file : null,
          // An approval is only ever the person's, and only of a reading that needs no decision.
          reviewed: s.reviewed && canApproveInline(ready),
        };
      }
      return { ...item, reviewed: false };
    });
    this.list = list;
    this.counter = parsed.counter;
    this.stopped = parsed.stopped || unsent;
    this.emit();
    return true;
  }

  dispose() {
    this.disposed = true;
    this.list.forEach((i) => this.release(i));
    this.listeners.clear();
  }
}
