import {
  MAX_BOTTLES_PER_ADD,
  VintageYearSchema,
  WINE_TYPES,
  type AddBottlesResult,
  type DraftFields,
  type ScanResult,
  type WineSummary,
} from "@cellr/domain";
import { ApiError } from "../api/client";
import type { Batch, BatchItem, BatchStop, BottleMove, ReadState, SentAdd } from "./batch-item";
import { AUTO_PLACE, type PlaceChoice } from "./batch-places";
import { EMPTY_FIELDS } from "./review";
import type { WineChoice } from "./store";

/**
 * A BATCH SCAN AS IT IS KEPT ON THE DEVICE (docs/mobile/KEPT-BATCH.md; where it lies: scan/batch-keep.ts): one record
 * for the batch and one for each of its photos, as JSON. Pure, so every rule is unit-tested.
 *
 * - ONE VERSION for all of it. It goes up only for a change an older app would read wrongly. A record of a newer version
 *   is never guessed at (`NEWER`).
 * - WHAT THIS VERSION DOES NOT KNOW IS KEPT. A name in a record that is not one of ours comes back as `extra` and is
 *   written again with it; what the server answered, the wine chosen and the new wine's fields are kept whole. So a later
 *   app can add to a photo without a new version, and this one does not lose it.
 * - A VALUE THAT CANNOT BE RIGHT is replaced by the careful one: not chosen, not confirmed, perhaps added, perhaps read.
 */
export const KEPT_VERSION = 1;

/** The record is from a newer app. */
export const NEWER = "newer";

type Raw = Record<string, unknown>;

/** What is kept of the batch itself. Its photos are records of their own. */
export interface KeptHead {
  startedAt: number;
  /** When anything of it was last written. */
  touchedAt: number;
  /** As `Batch.sessionId`. */
  sessionId: string | null | undefined;
  counter: number;
  limit: number;
  stop: BatchStop | null;
  /** Of the photos neither added nor left out, for the question at the next start: read without opening them. */
  photos: number;
  bottles: number;
}

/** A photo's picture on the device. `side`: only the front now; one of another side is kept as it is. */
export interface KeptPicture {
  /** The full picture's file; null once it was deleted, as it cannot be read again. */
  file: string | null;
  width: number;
  height: number;
  small: string | null;
}

export interface Read<T> {
  value: T;
  extra: Raw;
}

const objectOf = (value: unknown): Raw | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : null;
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const whole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): number | null =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max
    ? (value as number)
    : null;

/** The record behind a text: `NEWER`, or null when it is none. */
function recordOf(json: string): Raw | typeof NEWER | null {
  try {
    const raw = objectOf(JSON.parse(json));
    const version = whole(raw?.v, 1);
    if (!raw || version === null) return null;
    return version > KEPT_VERSION ? NEWER : raw;
  } catch {
    return null;
  }
}

const has = (known: object, name: string) => Object.prototype.hasOwnProperty.call(known, name);
const without = (raw: Raw, known: object): Raw =>
  Object.fromEntries(Object.entries(raw).filter(([name]) => !has(known, name)));

// ---- The batch ---------------------------------------------------------------------------------------------------

/** What to keep of a batch now. */
export function headOf(batch: Batch, startedAt: number, touchedAt: number): KeptHead {
  const open = batch.items.filter((i) => !i.saved && !i.dropped);
  return {
    startedAt,
    touchedAt,
    sessionId: batch.sessionId,
    counter: batch.counter,
    limit: batch.limit,
    stop: batch.stop,
    photos: open.length,
    bottles: open.reduce((sum, i) => sum + (i.mayHaveSaved && i.sent ? i.sent : i).quantity, 0),
  };
}

export const headText = (head: KeptHead, extra: Raw = {}): string =>
  JSON.stringify({ ...extra, v: KEPT_VERSION, ...head });

function stopOf(value: unknown): BatchStop | null {
  const raw = objectOf(value);
  switch (raw?.reason) {
    case "limit":
    case "budget":
      return { reason: raw.reason, until: whole(raw.until, 0) };
    case "consent":
    case "refused":
    case "unreached":
      return { reason: raw.reason };
    default:
      return null;
  }
}

export function readHead(json: string): Read<KeptHead> | typeof NEWER | null {
  const raw = recordOf(json);
  if (raw === null || raw === NEWER) return raw;
  const startedAt = whole(raw.startedAt, 0);
  const touchedAt = whole(raw.touchedAt, 0);
  if (startedAt === null || touchedAt === null) return null;
  const value: KeptHead = {
    startedAt,
    touchedAt,
    sessionId: raw.sessionId === null ? null : (text(raw.sessionId) ?? undefined),
    counter: whole(raw.counter, 0) ?? 0,
    limit: whole(raw.limit, 1) ?? 1,
    stop: stopOf(raw.stop),
    photos: whole(raw.photos, 0) ?? 0,
    bottles: whole(raw.bottles, 0) ?? 0,
  };
  return { value, extra: without(raw, { v: 0, ...value }) };
}

// ---- A photo -----------------------------------------------------------------------------------------------------

/**
 * What of a photo is not in its record: its files are named apart, `saving` is said by what was sent, and a value being
 * typed is gone with the editor (the last one that read stays, as when the editor is closed).
 */
type NotKept = "photo" | "thumbUri" | "saving" | "detailsHeld";
type ItemRecord = Record<Exclude<keyof BatchItem, NotKept>, unknown> & { photos: unknown };

/** An error as far as the screen and the rules tell errors apart: the server's (or its absence), or any other. */
const errorRecord = (error: unknown): Raw | null => {
  if (!error) return null;
  if (!(error instanceof ApiError)) return { code: null };
  const { code, retryable, retryAfterSeconds, status, serverMessage } = error;
  return { code, retryable, retryAfterSeconds, status, message: serverMessage };
};
function errorOf(value: unknown): unknown {
  const raw = objectOf(value);
  if (!raw) return null;
  const code = text(raw.code);
  if (code === null) return new Error("Kept without its reason.");
  return new ApiError(
    code as ApiError["code"],
    text(raw.message) ?? "",
    raw.retryable === true,
    whole(raw.retryAfterSeconds, 0),
    whole(raw.status, 100, 599),
  );
}

export function itemText(item: BatchItem, picture: KeptPicture | null, extra: Raw = {}): string {
  const { photos: others, ...rest } = extra;
  const record: ItemRecord = {
    key: item.key,
    n: item.n,
    photos: [
      ...(picture ? [{ side: "front", ...picture }] : []),
      ...(Array.isArray(others) ? others : []),
    ],
    sentIn: item.sentIn,
    lostAt: item.lostAt,
    read: item.read,
    result: item.result,
    readError: errorRecord(item.readError),
    choice: item.choice,
    fields: item.fields,
    editingNew: item.editingNew,
    year: item.year,
    vintageSet: item.vintageSet,
    quantity: item.quantity,
    priceCents: item.priceCents,
    purchasedAt: item.purchasedAt,
    place: item.place,
    confirmed: item.confirmed,
    // one on its way: the places, read again, say where the bottle is
    moves: Object.fromEntries(
      Object.entries(item.moves)
        .filter(([, move]) => move.status !== "moving")
        .map(([id, move]) => [
          id,
          move.status === "failed" ? { ...move, error: errorRecord(move.error) } : move,
        ]),
    ),
    createdWine: item.createdWine,
    mergedInto: item.mergedInto,
    dropped: item.dropped,
    unclear: item.unclear,
    saved: item.saved,
    saveAttempts: item.saveAttempts,
    // being added right now, its add sent or about to be: it may be in the cellar
    mayHaveSaved: item.mayHaveSaved || (item.saving && item.sent !== null && !item.saved),
    sent: item.sent,
    saveError: errorRecord(item.saveError),
  };
  return JSON.stringify({ ...rest, v: KEPT_VERSION, ...record });
}

const OUTCOMES: readonly unknown[] = ["found", "choose", "new", "unread"];
/** What the server answered, whole: only its outline is checked, as the server itself does with one it kept. */
function resultOf(value: unknown): ScanResult | null {
  const raw = objectOf(value);
  if (!raw || typeof objectOf(raw.image)?.id !== "string" || !OUTCOMES.includes(raw.outcome))
    return null;
  if (!Array.isArray(raw.matches) || (raw.facts !== null && !objectOf(raw.facts))) return null;
  return raw as unknown as ScanResult;
}

const wineOf = (value: unknown): WineSummary | null => {
  const raw = objectOf(value);
  return raw && [raw.id, raw.producer, raw.name].every((part) => typeof part === "string")
    ? (raw as unknown as WineSummary)
    : null;
};
function choiceOf(value: unknown): WineChoice | null {
  const raw = objectOf(value);
  const wine = objectOf(raw?.wine);
  if (raw?.kind === "existing") return wineOf(wine) && (raw as unknown as WineChoice);
  if (raw?.kind !== "new" || typeof wine?.producer !== "string" || typeof wine.name !== "string")
    return null;
  return raw as unknown as WineChoice;
}
const isType = (value: unknown): boolean =>
  value === null || (WINE_TYPES as readonly unknown[]).includes(value);
function fieldsOf(value: unknown): DraftFields {
  const raw = objectOf(value) ?? {};
  const right = Object.entries(raw).filter(([name, field]) =>
    name === "type" ? isType(field) : !has(EMPTY_FIELDS, name) || typeof field === "string",
  );
  return { ...EMPTY_FIELDS, ...Object.fromEntries(right) };
}

function placeOf(value: unknown): PlaceChoice {
  const raw = objectOf(value);
  if (raw?.kind === "none") return { kind: "none" };
  const locationId = text(raw?.locationId);
  const label = text(raw?.label);
  if (!raw || locationId === null || label === null) return AUTO_PLACE;
  if (raw.kind === "unit") return { kind: "unit", locationId, label };
  const row = whole(raw.row, 1);
  const col = whole(raw.col, 1);
  return raw.kind === "spot" && row !== null && col !== null
    ? { kind: "spot", locationId, label, row, col }
    : AUTO_PLACE;
}

function movesOf(value: unknown): Record<string, BottleMove> {
  const moves: Record<string, BottleMove> = {};
  for (const [id, entry] of Object.entries(objectOf(value) ?? {})) {
    const raw = objectOf(entry);
    const to = objectOf(raw?.spot);
    const locationId = text(to?.locationId);
    const row = whole(to?.row, 1);
    const col = whole(to?.col, 1);
    const spot =
      locationId !== null && row !== null && col !== null ? { locationId, row, col } : null;
    if (to && !spot) continue;
    if (raw?.status === "placed") moves[id] = { status: "placed", spot };
    if (raw?.status === "failed") moves[id] = { status: "failed", spot, error: errorOf(raw.error) };
  }
  return moves;
}

function sentOf(value: unknown): SentAdd | null {
  const raw = objectOf(value);
  const wineId = text(raw?.wineId);
  const quantity = whole(raw?.quantity, 1, MAX_BOTTLES_PER_ADD);
  if (!raw || wineId === null || quantity === null) return null;
  const row = whole(objectOf(raw.slot)?.row, 1);
  const col = whole(objectOf(raw.slot)?.col, 1);
  return {
    wineId,
    year: whole(raw.year, 1),
    quantity,
    priceCents: whole(raw.priceCents, 0),
    purchasedAt: text(raw.purchasedAt),
    locationId: text(raw.locationId),
    slot: row !== null && col !== null ? { row, col } : null,
  };
}

function savedOf(value: unknown): AddBottlesResult | null {
  const raw = objectOf(value);
  const ids = raw?.bottleIds;
  if (!raw || !wineOf(raw.wine) || !Array.isArray(ids)) return null;
  if (!ids.every((id) => typeof id === "string")) return null;
  if (whole(raw.placed, 0) === null || whole(raw.unplaced, 0) === null) return null;
  return raw as unknown as AddBottlesResult;
}

const READS: readonly unknown[] = [
  "waiting",
  "reading",
  "read",
  "failed",
  "consent",
  "paused",
  "lost",
] satisfies ReadState[];

function pictureOf(value: unknown): KeptPicture | null {
  const raw = objectOf(value);
  const width = whole(raw?.width, 1);
  const height = whole(raw?.height, 1);
  if (!raw || width === null || height === null) return null;
  return { file: text(raw.file), width, height, small: text(raw.small) };
}

export interface KeptItem {
  /** Its `photo` and `thumbUri` are null: `picture` names the files. */
  item: BatchItem;
  picture: KeptPicture | null;
}

/**
 * A photo as it was kept. It says what was under way, and does not say it is over: one that was being read is still
 * `reading` (whoever goes on asks the server's batch first), one that was being added `mayHaveSaved`.
 */
export function readItem(json: string): Read<KeptItem> | typeof NEWER | null {
  const raw = recordOf(json);
  if (raw === null || raw === NEWER) return raw;
  const key = text(raw.key);
  const n = whole(raw.n, 1);
  if (key === null || n === null) return null;
  const photos: unknown[] = Array.isArray(raw.photos) ? raw.photos : [];
  const isFront = (photo: unknown) => objectOf(photo)?.side === "front";
  const front = photos.find(isFront);
  const others = photos.filter((photo) => !isFront(photo));

  const result = resultOf(raw.result);
  const sentIn = text(raw.sentIn);
  // read, but its answer cannot be: asked again for free where it was sent, never simply read a second time
  const known = READS.includes(raw.read) && (raw.read !== "read" || result !== null);
  const read = known ? (raw.read as ReadState) : result ? "read" : "lost";
  const year = VintageYearSchema.nullable().safeParse(raw.year);
  const saved = savedOf(raw.saved);
  const sent = sentOf(raw.sent);
  const quantity = whole(raw.quantity, 1, MAX_BOTTLES_PER_ADD);
  const price = raw.priceCents === null ? null : (whole(raw.priceCents, 0) ?? undefined);
  const choice = choiceOf(raw.choice);
  // an add that went out and whose answer is not here: the server's list of keys tells, or the same add again
  const mayHaveSaved = !saved && (raw.mayHaveSaved === true || Boolean(raw.saved));
  // whatever had to be guessed is looked at again before it is added
  const asKept = year.success && quantity !== null && price !== undefined;

  const record = {
    key,
    n,
    sentIn,
    lostAt: whole(raw.lostAt, 0),
    read,
    result,
    readError: errorOf(raw.readError),
    choice,
    fields: fieldsOf(raw.fields),
    editingNew: raw.editingNew === true,
    year: year.success ? year.data : null,
    vintageSet: raw.vintageSet === true && asKept,
    quantity: quantity ?? 1,
    priceCents: price ?? null,
    purchasedAt: text(raw.purchasedAt),
    place: placeOf(raw.place),
    confirmed: raw.confirmed === true && asKept && choice !== null,
    moves: movesOf(raw.moves),
    createdWine: wineOf(raw.createdWine),
    mergedInto: text(raw.mergedInto),
    dropped: raw.dropped === true,
    unclear: raw.unclear === true,
    saved,
    saveAttempts: whole(raw.saveAttempts, 0) ?? 0,
    mayHaveSaved,
    sent,
    saveError: errorOf(raw.saveError),
  } satisfies Omit<BatchItem, NotKept>;
  return {
    value: {
      item: { ...record, photo: null, thumbUri: null, saving: false, detailsHeld: false },
      picture: pictureOf(front),
    },
    extra: {
      ...without(raw, { v: 0, photos: 0, ...record }),
      ...(others.length > 0 && { photos: others }),
    },
  };
}

/** The files a photo's record names, also those of a side this version does not know. */
export const filesOf = ({ value, extra }: Read<KeptItem>): string[] =>
  [value.picture, ...(Array.isArray(extra.photos) ? extra.photos : [])].flatMap((photo) => {
    const raw = objectOf(photo);
    return [raw?.file, raw?.small].filter((name): name is string => typeof name === "string");
  });
