import {
  AI_SHARE_USED,
  MAX_BOTTLES_PER_ADD,
  SCAN_OUTCOMES,
  VintageYearSchema,
  WINE_FIELDS,
  WINE_TYPES,
  type AddBottlesResult,
  type AiSharePeriod,
  type DraftFields,
  type LabelFacts,
  type LabelMatch,
  type ScanResult,
  type WineSummary,
} from "@cellr/domain";
import { ApiError } from "../api/client";
import type { Batch, BatchItem, BatchStop, BottleMove, ReadState, SentAdd } from "./batch-item";
import { AUTO_PLACE, type PlaceChoice } from "./batch-places";
import { EMPTY_FIELDS, type UsedRecord } from "./review";
import type { WineChoice } from "./store";

/**
 * A BATCH SCAN AS IT IS KEPT ON THE DEVICE (docs/mobile/KEPT-BATCH.md; where it lies: scan/batch-keep.ts): one record
 * for the batch and one for each of its photos, as JSON. Pure, so every rule is unit-tested.
 *
 * - ONE VERSION for all of it. It goes up only for a change an older app would read wrongly. A record of a newer version
 *   is never guessed at (`NEWER`).
 * - WHAT THIS VERSION DOES NOT KNOW IS KEPT. A name in a record that is not one of ours comes back as `extra` and is
 *   written again with it; what the server answered, the wine chosen, the new wine's fields, the place, what was sent to
 *   add it, where its bottles went and why the batch stopped keep theirs themselves. So a later app can add to a photo
 *   without a new version, and this one does not lose it. (A new value of a name we do know, such as another kind of
 *   place, is not kept: that is a new version.)
 * - THE SERVER'S SHAPES (`ScanResult`, `WineSummary`, `AddBottlesResult`) CHANGE OVER TIME TOO, and a batch kept by an
 *   older app has them as they were then. ADDING A FIELD TO ONE OF THEM IN THE DOMAIN: make it optional, and every screen
 *   then copes with a batch that has none. A field that is not optional must be added to the checks below
 *   (`Needed`: it does not compile without), and then a kept answer without it does not fit: a reading becomes `lost`
 *   and is asked from the server again, for free, a wine is chosen again, an add is asked with its own key. If that is
 *   not good enough, or an old value now means something else: `KEPT_VERSION` goes up, and the old version is read here.
 * - A VALUE THAT CANNOT BE RIGHT is replaced by the careful one: not chosen, not confirmed, perhaps added, perhaps read.
 */
export const KEPT_VERSION = 1;

/** The record is from a newer app. */
export const NEWER = "newer";

type Raw = Record<string, unknown>;

/** What is kept of the batch itself. Its photos are records of their own; when it began is said with its key. */
export interface KeptHead {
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
/** As read, with every name of it this version does not know. */
const withRest = <T extends object>(raw: Raw, known: T): T => ({
  ...without(raw, known),
  ...known,
});

type Check = (value: unknown) => boolean;
/** A check for every field that is always there: one that is new and not optional does not compile until it is here. */
type Needed<T> = { [K in keyof T as undefined extends T[K] ? never : K]-?: Check };
const fits = <T>(value: unknown, needed: Needed<T>): boolean => {
  const raw = objectOf(value);
  return raw !== null && Object.entries<Check>(needed).every(([name, right]) => right(raw[name]));
};
const isText: Check = (value) => typeof value === "string";
const isNumber: Check = (value) => typeof value === "number";
const orNull =
  (right: Check): Check =>
  (value) =>
    value === null || right(value);
const listOf =
  (right: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(right);
const oneOf =
  (values: readonly unknown[]): Check =>
  (value) =>
    values.includes(value);

/** Whose AI limit it was: the person's own, for the day or the month. Null for anything else: everybody's. */
const shareOf = (value: unknown): AiSharePeriod | null =>
  typeof value === "string" && has(AI_SHARE_USED, value) ? (value as AiSharePeriod) : null;

// ---- The batch ---------------------------------------------------------------------------------------------------

/** What is still to do of these photos. */
export function leftOf(items: readonly BatchItem[]): Pick<KeptHead, "photos" | "bottles"> {
  const open = items.filter((i) => !i.saved && !i.dropped);
  return {
    photos: open.length,
    bottles: open.reduce((sum, i) => sum + (i.mayHaveSaved && i.sent ? i.sent : i).quantity, 0),
  };
}

/** What to keep of a batch now. */
export function headOf(batch: Batch, touchedAt: number): KeptHead {
  return {
    touchedAt,
    sessionId: batch.sessionId,
    counter: batch.counter,
    limit: batch.limit,
    stop: batch.stop,
    ...leftOf(batch.items),
  };
}

export const headText = (head: KeptHead, extra: Raw = {}): string =>
  JSON.stringify({ ...extra, v: KEPT_VERSION, ...head });

function stopOf(value: unknown): BatchStop | null {
  const raw = objectOf(value);
  switch (raw?.reason) {
    case "limit":
      return withRest(raw, { reason: raw.reason, until: whole(raw.until, 0) });
    case "budget":
      return withRest(raw, {
        reason: raw.reason,
        share: shareOf(raw.share),
        since: whole(raw.since, 0),
      });
    case "consent":
    case "device":
    case "refused":
    case "resumed":
    case "storage":
    case "unchecked":
    case "unreached":
      return withRest(raw, { reason: raw.reason });
    default:
      return null;
  }
}

export function readHead(json: string): Read<KeptHead> | typeof NEWER | null {
  const raw = recordOf(json);
  if (raw === null || raw === NEWER) return raw;
  const touchedAt = whole(raw.touchedAt, 0);
  if (touchedAt === null) return null;
  const value: KeptHead = {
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
 * What of a photo is not in its record: its files are named apart, `saving` is said by what was sent, a value being
 * typed is gone with the editor (the last one that read stays, as when the editor is closed), and `addLostAt` is counted
 * from the start of the app again.
 */
type NotKept = "photo" | "thumbUri" | "saving" | "detailsHeld" | "addLostAt";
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
    record: item.record,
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

const WINE: Needed<WineSummary> = {
  id: isText,
  producer: isText,
  name: isText,
  type: oneOf(WINE_TYPES),
  countryCode: orNull(isText),
  region: orNull(isText),
};
const wineOf = (value: unknown): WineSummary | null =>
  fits<WineSummary>(value, WINE) ? (value as WineSummary) : null;

const FACTS: Needed<LabelFacts> = {
  producer: orNull(isText),
  name: orNull(isText),
  year: orNull(isNumber),
  nonVintage: (value) => typeof value === "boolean",
  type: orNull(oneOf(WINE_TYPES)),
  countryCode: orNull(isText),
  region: orNull(isText),
  appellation: orNull(isText),
  grapes: listOf(isText),
  abv: orNull(isNumber),
  volumeMl: orNull(isNumber),
  confidence: (value) =>
    fits<LabelFacts["confidence"]>(value, { producer: isText, name: isText, year: isText }),
};
const RESULT: Needed<ScanResult> = {
  image: (value) => typeof objectOf(value)?.id === "string",
  outcome: oneOf(SCAN_OUTCOMES),
  facts: orNull((value) => fits<LabelFacts>(value, FACTS)),
  matches: listOf((value) =>
    fits<LabelMatch>(value, { wine: (wine) => wineOf(wine) !== null, score: isNumber }),
  ),
  // another reason is one this app has no words for, and says it could not be read, as when the server gives it
  reason: orNull(isText),
  labelCorners: orNull(listOf(() => true)),
};
/** What the server answered, whole, when it is what this version works with. A share we have no words for is left out. */
function resultOf(value: unknown): ScanResult | null {
  if (!fits<ScanResult>(value, RESULT)) return null;
  const { share, ...result } = value as ScanResult;
  const known = shareOf(share);
  return known ? { ...result, share: known } : result;
}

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

/** The external source's record used; without the fields it filled in, nothing is credited to it. */
function usedOf(value: unknown): UsedRecord | null {
  const raw = objectOf(value);
  const id = text(raw?.id);
  if (id === null) return null;
  const before = objectOf(raw?.before) ?? {};
  const right = WINE_FIELDS.filter((f) =>
    f === "type"
      ? has(before, f) && (before[f] === null || isType(before[f]))
      : typeof before[f] === "string",
  );
  return { id, before: Object.fromEntries(right.map((f) => [f, before[f]])) };
}

function placeOf(value: unknown): PlaceChoice {
  const raw = objectOf(value);
  if (raw?.kind === "none") return withRest(raw, { kind: "none" });
  if (raw?.kind === "auto") return withRest(raw, AUTO_PLACE);
  const locationId = text(raw?.locationId);
  const label = text(raw?.label);
  if (!raw || locationId === null || label === null) return AUTO_PLACE;
  if (raw.kind === "unit") return withRest(raw, { kind: "unit", locationId, label });
  const row = whole(raw.row, 1);
  const col = whole(raw.col, 1);
  return raw.kind === "spot" && row !== null && col !== null
    ? withRest(raw, { kind: "spot", locationId, label, row, col })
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
      to && locationId !== null && row !== null && col !== null
        ? withRest(to, { locationId, row, col })
        : null;
    if (!raw || (to && !spot)) continue;
    if (raw.status === "placed") moves[id] = withRest(raw, { status: "placed", spot });
    if (raw.status === "failed")
      moves[id] = withRest(raw, { status: "failed", spot, error: errorOf(raw.error) });
  }
  return moves;
}

function sentOf(value: unknown): SentAdd | null {
  const raw = objectOf(value);
  const wineId = text(raw?.wineId);
  const quantity = whole(raw?.quantity, 1, MAX_BOTTLES_PER_ADD);
  if (!raw || wineId === null || quantity === null) return null;
  const slot = objectOf(raw.slot);
  const row = whole(slot?.row, 1);
  const col = whole(slot?.col, 1);
  // an unknown name is kept in the record; what goes out is what `addBottles` knows (api/bottles.ts)
  return withRest(raw, {
    wineId,
    year: whole(raw.year, 1),
    quantity,
    priceCents: whole(raw.priceCents, 0),
    purchasedAt: text(raw.purchasedAt),
    locationId: text(raw.locationId),
    slot: slot && row !== null && col !== null ? withRest(slot, { row, col }) : null,
  });
}

const isCount: Check = (value) => whole(value, 0) !== null;
const SAVED: Needed<AddBottlesResult> = {
  wine: (value) => wineOf(value) !== null,
  vintageId: isText,
  year: orNull(isNumber),
  bottleIds: listOf(isText),
  placed: isCount,
  unplaced: isCount,
  placeLabel: orNull(isText),
};
const savedOf = (value: unknown): AddBottlesResult | null =>
  fits<AddBottlesResult>(value, SAVED) ? (value as AddBottlesResult) : null;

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
  const saved = savedOf(raw.saved);
  // read, but its answer cannot be, or does not fit any more: asked again for free where it was sent, never simply read a
  // second time. One whose bottles are in needs none
  const known =
    READS.includes(raw.read) && (raw.read !== "read" || result !== null || saved !== null);
  const read = known ? (raw.read as ReadState) : result ? "read" : "lost";
  const year = VintageYearSchema.nullable().safeParse(raw.year);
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
    record: usedOf(raw.record),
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
export const filesOf = ({ value, extra }: Read<Pick<KeptItem, "picture">>): string[] =>
  [value.picture, ...(Array.isArray(extra.photos) ? extra.photos : [])].flatMap((photo) => {
    const raw = objectOf(photo);
    return [raw?.file, raw?.small].filter((name): name is string => typeof name === "string");
  });
