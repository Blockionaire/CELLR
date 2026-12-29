import {
  askedBecause,
  checkFields,
  knownMessage,
  MAX_BOTTLES_PER_ADD,
  normalizeText,
  sameName,
  saysWhichWine,
  SCAN_BATCH_LIMIT,
  VintageYearSchema,
  type AddBottlesResult,
  type DraftFields,
  type FieldCheck,
  type RackUnit,
  type RackView,
  type ScanResult,
  type ScanSessionSummary,
  type WineSummary,
  type WineType,
} from "@cellr/domain";
import { addBottles, createWine, type Spot } from "../api/bottles";
import {
  ApiError,
  NotSentError,
  PersonChangedError,
  type ApiClient,
  type RequestOptions,
} from "../api/client";
import { scanLabel, type LocalPhoto } from "../api/scan";
import { moveBottleTo, NO_PLACE } from "../api/places";
import { lookupAdds } from "../api/add-lookup";
import { completeScanSession, fetchSessionItems, startScanSession } from "../api/scan-sessions";
import { mayHaveHappened } from "../api/write-runner";
import {
  BATCH_LIMIT,
  newItem,
  sinceLaunch,
  type Batch,
  type BatchItem,
  type BottleMove,
  type SentAdd,
} from "./batch-item";
import {
  hasSpot,
  placesLeft,
  planPlaces,
  savePlaceOf,
  sendOrder,
  type LostPlace,
  type PlaceChoice,
  type PlannedPlace,
  type PlanItem,
} from "./batch-places";
import { leftOf } from "./batch-format";
import { isKept, type KeptAnswer, type KeptBatches, type Unfinished } from "./batch-kept";
import { BY_HAND, photoIdOf } from "./by-hand";
import type { AiConsentGate } from "./consent-gate";
import {
  defaultChoice,
  readMayHaveReached,
  yearOf,
  type Camera,
  type PhotoFiles,
  type PhotoSource,
  type Viewfinder,
} from "./flow";
import {
  conflictsOf,
  EMPTY_FIELDS,
  existingOrigins,
  fieldsProblem,
  nearlyOwn,
  creditOf,
  newWineOf,
  newWineOrigins,
  offeredBy,
  recordAfter,
  recordOf,
  reviewOf,
  type NearWine,
  type UsedRecord,
} from "./review";
import type { WineChoice } from "./store";

export type { Batch, BatchItem, BatchStop, BottleMove, ReadState, SentAdd } from "./batch-item";

/**
 * SCANNING SEVERAL BOTTLES IN A ROW (the web's batch scan, apps/web/src/features/scan/queue.ts, on the same routes):
 * photos are taken one after another and read in the background, one at a time, while the person goes on. Then
 * everything is checked and confirmed, corrected or left out, every photo gets its own place (the app proposes one), and
 * it is all saved at once.
 * Plain TypeScript over the API calls, like the single scan (scan/flow.ts), so every rule is unit-tested
 * (batch.test.ts):
 *
 * READING (paid: each reading of a photo may be a model call)
 * - Only a photo the person took or picked is read, once, by itself; anything more is an explicit tap (`readAgain`,
 *   `resume`). One photo at a time, so a phone holds one upload in memory, never twenty.
 * - The AI consent gate is asked before EVERY photo (scan/consent-gate.ts), with the same withdrawal stop as the
 *   single scan: a withdrawal tapped while a photo is prepared stops it right before it would leave.
 * - The photos are sent in one batch of the server's (`POST /scan-sessions`, started with the first photo), each
 *   with its own uuid (`sessionItem`). The server refuses a household that may not scan a batch (FORBIDDEN): the
 *   batch then stops and says so. A batch that ended meanwhile (NOT_FOUND) is replaced once, for the same photo.
 * - A batch holds more photos here (`BATCH_LIMIT`) than one of the server's: when that one is full, the next photo starts
 *   another (`ensureSession`). A lost answer is always asked from the one its photo was sent in.
 * - An answer lost on the way (no answer, a server error) is never paid for twice: the photo is not read again.
 *   Its answer is asked from the server's batch it was sent in (`check`, `GET /scan-sessions/:id/items`, free), also
 *   when a new batch was started since. The server never having seen the photo is the one case where it may be read
 *   again, and then only by a tap, and only once a second look, a while after the answer was lost, still does not
 *   find it (a first look may come before the server noted the photo). The batch stops at a lost answer, so a
 *   connection that drops cannot put every photo in that state.
 * - The household's hourly scan allowance or the platform's AI budget (an unread answer, reason limit or budget,
 *   which the server gives back without counting it), or a 429 that may pass (`retryable`, with or without a time),
 *   stops the batch: the photos still waiting are kept, and go on
 *   when the person taps (`resume`). So does a missing consent.
 * - A full photo is deleted as soon as it cannot be read again; the small copy stays for the list.
 *
 * SAVING (`save`)
 * - Every photo is one add with one idempotency key, made with the photo and never changed (the same uuid as its
 *   `sessionItem`). Once a save of it may have gone through, it is sent again exactly as it was (`sent`: its wine,
 *   year, count, price, date and place), whatever happened to the photo it followed. Each add: how many bottles of it (1 unless the person says more, up to MAX_BOTTLES_PER_ADD), their price and
 *   purchase date, as add by hand has them (features/add/manual.ts). A retry sends the same key, so a lost answer
 *   never adds bottles twice (`POST /bottles`, add_bottles_once). A new wine is created first, once, and reused.
 * - The same wine twice becomes a count when the person says so (`merge`): the photo then follows the other photo's
 *   wine and year, and is still its own add with its own key and its own photo. The batch never merges by itself.
 * - Only photos that are READY are added (`ready`): read, a wine and a vintage, and either read with confidence or
 *   confirmed by the person (`confirm`). The others wait in the list, saying what they need.
 * - Every photo has its own place (`setPlaceFor`; `setPlaceForAll` is the shortcut): the app proposes one, the
 *   person may choose a place, an exact spot or none (scan/batch-places.ts plans them, never one spot twice). Its
 *   first bottle is sent with its spot; a spot taken meanwhile (409) adds nothing, and another can be chosen. A place
 *   can still be changed for every photo not added yet, also after others were added.
 * - A bottle that got no spot (the place was full, or none was chosen) can be placed afterwards (`placeBottle`,
 *   `PATCH /bottles/:id`, as Places moves a bottle).
 * - The result is honest per photo: saved, not saved (the server refused it: nothing was added), or "may have been
 *   saved" (no answer: the photo is frozen, and only a retry with its key, or the cellar, can tell).
 *
 * WHOSE IT IS
 * - A batch belongs to one person and one household: a switch of either, a sign-out or a session that ends drops it,
 *   its photo files included (`scopeChanged`, the wipe list), also while a step of it is on its way. What the device keeps
 *   of it goes too; only when another household is active are they told first (`kept` answers `household`). A switch
 *   made in this app warns beforehand (`unfinished`), and then takes the batch along (`abandon`).
 *
 * CLOSING THE APP does not end it (scan/batch-kept.ts keeps it on the device, sealed; docs/mobile/KEPT-BATCH.md)
 * - `kept` says what of this person's is there, `open` goes on with it. Opening sends no photo and adds no bottle: photos
 *   not read yet wait for a tap (`resume`), a photo that was being read is a lost answer (`check`, free), and the server
 *   is asked which photos have their bottles in already (`POST /bottles/lookup`): also those that wait, as a phone put
 *   back from its own back-up has the batch of that day. None of them is read before that answer is there.
 * - Right before a photo is sent, the device says that it is: when it cannot, the photo is not sent (stop `device`).
 */

// ---- What the screen shows -------------------------------------------------------------------------------------

export type ItemState =
  | "waiting"
  | "reading"
  | "found"
  | "check"
  | "failed"
  | "consent"
  | "paused"
  | "lost"
  | "counted"
  | "saving"
  | "saved"
  | "unsure"
  /** It may have been added, and the server's refusals will not tell (`unclear`). */
  | "unclear"
  /** Such a photo, put aside by the person after a look in the cellar. */
  | "setAside"
  | "notSaved"
  | "dropped";

/**
 * What to look at in what this photo would be added as (the domain's field-checks): all of a new wine, only the vintage
 * of a wine that is there. A country that is only not filled in ("open") keeps nothing from being added at once.
 */
export function checksOf(item: BatchItem, choice: WineChoice | null = item.choice): FieldCheck[] {
  const fresh = choice?.kind !== "existing";
  return checkFields({ ...(fresh ? item.fields : EMPTY_FIELDS), year: item.year });
}

const target = (batch: Batch, item: BatchItem): BatchItem | null =>
  item.mergedInto ? (batch.items.find((i) => i.key === item.mergedInto) ?? null) : null;

/** The wine and year this photo's bottle is saved as: its own, or those of the photo it follows. */
export function effective(
  batch: Batch,
  item: BatchItem,
): { choice: WineChoice | null; year: number | null; vintageSet: boolean; wineId: string | null } {
  const into = target(batch, item);
  const from = into ?? item;
  return {
    choice: from.choice,
    year: from.year,
    vintageSet: from.vintageSet,
    // always the wine chosen now (a new wine, once created, is chosen as the wine it became): never an earlier one
    wineId: from.choice?.kind === "existing" ? from.choice.wine.id : null,
  };
}

/** A reading that needs no decision: a wine chosen, nothing hard to read, a vintage decided. */
function confident(item: BatchItem): boolean {
  const r = item.result;
  if (!r || !item.choice || r.outcome === "unread" || r.outcome === "choose") return false;
  if (r.facts && Object.values(r.facts.confidence).includes("low")) return false;
  // a new wine of which no name was read, only the region that stands in for it
  if (item.choice.kind === "new" && r.facts && !saysWhichWine(r.facts)) return false;
  // a new wine with something to look at (its country is not where its region is, its producer is a grape), or a very
  // old vintage: somebody looks at it first
  if (checksOf(item).some((c) => c.kind !== "place" || c.issue.kind === "differs")) return false;
  return item.vintageSet;
}

/**
 * Nothing left to check: read with confidence, or confirmed by the person. A counted photo follows its first photo's
 * look only: its own reading is not shown, so it vouches for nothing (and "Count separately" needs its own look). A new
 * wine that nearly is one this batch made meanwhile needs a look too, also in the middle of adding them all.
 */
function looked(batch: Batch, item: BatchItem): boolean {
  const sure = (i: BatchItem) =>
    i.confirmed || (confident(i) && nearOf(batch, i, NONE).length === 0);
  if (item.mergedInto) {
    const into = target(batch, item);
    return into !== null && sure(into);
  }
  return sure(item);
}

/** What is missing before a wine can be accepted: a field of the new wine the label did not give. */
export type MissingField = "producer" | "name" | "type" | "other";

/**
 * What one tap on Confirm accepts for a photo that needs checking, shown on its card before the tap (with what the
 * label reads, always):
 * - the wine chosen;
 * - else the best match among the household's wines, but only when the label contradicts none of it (producer, name,
 *   kind, region, country): "Domaine X, Puligny-Montrachet" never becomes the household's "Domaine X, Bourgogne
 *   Blanc" by one tap;
 * - else the label as read, as a new wine, with the household's wines it might be (`others`) as the second choice,
 *   "Is it one of these?", in the review;
 * - a new wine the person started (`editingNew`) is theirs: never replaced by a match;
 * - nothing, when the label gives no usable name (`missing`: the first field to fill in).
 * Without a year on the label the vintage is a choice of its own (`vintageMissing`): a year, or no vintage.
 */
export interface QuickLook {
  wine: {
    choice: WineChoice;
    source: "chosen" | "match" | "reading" | "typed" | "record";
    /** With `record`: whose details are in it. */
    provider?: string;
  } | null;
  /** The household's wines it might also be: to compare in the review (never accepted by the one tap). */
  others: number;
  vintageMissing: boolean;
  missing: MissingField | null;
}

/**
 * Whether the label says something else than this wine about any of its parts. A label that gives no name of its own
 * is named by its appellation ("Domaine X, Puligny-Montrachet"), as the server's match and the suggested new wine
 * name it (the domain's `scoreWine`, `suggestWine`): a wine of another name is then contradicted too.
 */
function labelContradicts(wine: WineSummary, result: ScanResult): boolean {
  if (conflictsOf(existingOrigins(wine, result)).length > 0) return true;
  const facts = result.remembered ? null : result.facts;
  // a catalogue wine named by the label's own printed text agreed with that text (scan-provenance's rule)
  if (!facts || facts.name || !facts.appellation || (result.fromText && wine.catalog)) return false;
  const around = [wine.producer, facts.producer ?? ""];
  return ![wine.name, ...(wine.aliases ?? [])].some((n) => sameName(facts.appellation!, n, around));
}

/** The wines offered for this photo that are only a question, by the fields as they are now (`mayBeThisWine`: "ask"). */
const askedIn = (
  item: BatchItem,
  review: Pick<ReturnType<typeof reviewOf>, "offered">,
): WineSummary[] =>
  review.offered.filter((wine) => (askedBecause(item.fields, wine) ?? []).length > 0);

const sameFields = (a: DraftFields, b: DraftFields) =>
  a.producer === b.producer &&
  a.name === b.name &&
  a.type === b.type &&
  a.countryCode === b.countryCode &&
  a.region === b.region &&
  (a.appellation ?? "") === (b.appellation ?? "") &&
  (a.grapes ?? "") === (b.grapes ?? "");

export function quickLookOf(item: BatchItem): QuickLook {
  const vintageMissing = !item.vintageSet;
  const none = (others = 0): QuickLook => ({
    wine: null,
    others,
    vintageMissing,
    missing: fieldsProblem(item.fields) ?? "other",
  });
  const result = item.result;
  const review = result && result.outcome !== "unread" ? reviewOf(result) : null;
  /** Of a new wine: as the label was read, with an external source's details, or as the person typed it. */
  const written = (start: DraftFields) => {
    const hit = result && creditOf(item.record) ? recordOf(result, item.record) : null;
    if (hit) return { source: "record", provider: hit.provider!.name } as const;
    return { source: sameFields(item.fields, start) ? "reading" : "typed" } as const;
  };
  // a new wine being written: as read, or as the person typed it; the household's wines like it as a second choice
  if (item.choice?.kind === "new" && item.editingNew && review)
    return {
      wine: {
        choice: item.choice,
        ...written(review.start),
      },
      others: review.offered.length,
      vintageMissing,
      missing: null,
    };
  if (item.choice)
    return {
      wine: { choice: item.choice, source: "chosen" },
      others: 0,
      vintageMissing,
      missing: null,
    };
  if (!result || !review) return none();
  const asRead = newWineOf(item.fields, item.record);
  if (item.editingNew) {
    return asRead
      ? {
          wine: { choice: { kind: "new", wine: asRead }, ...written(review.start) },
          others: review.offered.length,
          vintageMissing,
          missing: null,
        }
      : none(review.offered.length);
  }
  // one there is something to ask about (its producer is written otherwise) is never taken with the one tap, nor passed
  // over for another: the card leads to the review then (`nearOf`)
  const best =
    review.status === "choose" && askedIn(item, review).length === 0
      ? review.offered[0]
      : undefined;
  if (best && !labelContradicts(best, result))
    return {
      wine: { choice: { kind: "existing", wine: best }, source: "match" },
      others: review.offered.length - 1,
      vintageMissing,
      missing: null,
    };
  return asRead
    ? {
        wine: { choice: { kind: "new", wine: asRead }, source: "reading" },
        others: review.offered.length,
        vintageMissing,
        missing: null,
      }
    : none(review.offered.length);
}

/**
 * What of a new wine was worked out from the label and not read off it (the country of "Alsace", the kind and the
 * grape of a "Riesling"), and stands as it was filled in: named on the card, also of a photo that needs no look, so nothing worked out is added unseen.
 */
export function workedOutOf(item: BatchItem): {
  type: WineType | null;
  countryCode: string | null;
  region: string | null;
  grapes: string | null;
} {
  const nothing = { type: null, countryCode: null, region: null, grapes: null };
  const result = item.result;
  if (!result || item.saved || quickLookOf(item).wine?.choice.kind !== "new") return nothing;
  const origins = newWineOrigins(reviewOf(result), item.fields, item.record);
  const of = (field: "countryCode" | "region" | "grapes") =>
    origins[field].source === "suggested" ? (item.fields[field] ?? null) : null;
  return {
    type: origins.type.source === "suggested" ? item.fields.type : null,
    countryCode: of("countryCode"),
    region: of("region"),
    grapes: of("grapes"),
  };
}

const NONE: readonly WineSummary[] = [];

/** The wines this batch made, known at once: the cellar's own list says them only once it was read again. */
export const madeIn = (batch: Batch): WineSummary[] =>
  batch.items.flatMap((i) => (i.createdWine ? [i.createdWine] : []));

/**
 * The household's wines (`own`, and those this batch made) that the new wine on a photo's card nearly is, and that the
 * server could not offer when it read the photo: they came after it. Not one of exactly that producer, name and kind:
 * the server adds the bottle to it by itself. While there are any, the card has no one tap: it
 * leads to the review, which shows them (`nearlyOwn`, the same rule there). Confirmed there as a new wine, it is one.
 * With them what the server offered as a question only (`askedIn`).
 */
export function nearOf(batch: Batch, item: BatchItem, own: readonly WineSummary[]): WineSummary[] {
  if (!item.result || quickLookOf(item).wine?.choice.kind !== "new") return [];
  const review = reviewOf(item.result);
  const known = offeredBy(review);
  // each wine only once for these fields: the list asks for every photo again at every change of the batch
  let seen = compared.get(item.fields);
  if (!seen) compared.set(item.fields, (seen = { own: new WeakMap(), made: new Map() }));
  let theirs = own.length > 0 ? seen.own.get(own) : [];
  if (!theirs) seen.own.set(own, (theirs = nearlyOwn(item.fields, own, known)));
  const made = madeIn(batch);
  const fresh = made.filter((wine) => !seen.made.has(wine));
  if (fresh.length > 0) {
    const found = nearlyOwn(item.fields, fresh, known);
    for (const wine of fresh) seen.made.set(wine, found.find((n) => n.wine.id === wine.id) ?? null);
  }
  const near = [...theirs, ...made.flatMap((wine) => seen.made.get(wine) ?? [])]
    .filter(({ reasons }) => !reasons.includes("own_identity"))
    .map(({ wine }) => wine);
  const all = [...askedIn(item, review), ...near];
  return all.filter((wine, i) => all.findIndex((w) => w.id === wine.id) === i);
}
/**
 * What was compared with a new wine's fields already: whole lists of the household's wines, and the wines of the batch one
 * by one. Apart, as some ask with the household's and some without (`looked`): in one place they would undo each other.
 */
const compared = new WeakMap<
  DraftFields,
  { own: WeakMap<readonly WineSummary[], NearWine[]>; made: Map<WineSummary, NearWine | null> }
>();

/**
 * A photo the main button adds now: it can be added (`savable`) and nothing is left to check (`looked`). A photo
 * that may already be in the cellar is always sent again, exactly as it was.
 */
export function ready(batch: Batch, item: BatchItem): boolean {
  if (item.saved || item.saving || item.unclear) return false;
  if (item.mayHaveSaved && item.sent) return !item.dropped;
  return savable(batch, item) && looked(batch, item);
}

/**
 * The photos the main button adds, and counts: ready, and not waiting for another place (a spot that clashes, a place
 * that is gone); a photo perhaps added is always sent again as it was.
 */
export function sendableOf(batch: Batch, plan: ReadonlyMap<string, PlannedPlace>): BatchItem[] {
  return batch.items.filter((i) => {
    if (!ready(batch, i)) return false;
    if (i.mayHaveSaved && i.sent) return true;
    const planned = plan.get(i.key);
    return !planned || savePlaceOf(planned) !== "hold";
  });
}

/** Its place may still be changed: not added, not on its way, not perhaps added, not left out. */
export const placeChangeable = (item: BatchItem): boolean =>
  !item.dropped && !item.saved && !item.saving && !item.mayHaveSaved;

/**
 * Where an added photo's bottles are now, as far as the places read (`units`) say: the last spot one of them is on,
 * no place when they are all without one, or undefined when the places read do not know them yet (read before the
 * add): then the spot they were sent with stands.
 */
function whereNow(
  item: BatchItem,
  units: readonly RackUnit[],
  unplaced: readonly { bottleId: string }[],
): PlaceChoice | undefined {
  const ids = new Set(item.saved?.bottleIds ?? []);
  if (ids.size === 0) return undefined;
  let at: PlaceChoice | undefined;
  for (const unit of units)
    for (const b of unit.bottles)
      if (ids.has(b.bottleId) && b.row !== null && b.col !== null)
        at = { kind: "spot", locationId: unit.id, label: unit.label, row: b.row, col: b.col };
  if (at) return at;
  // placed afterwards, and the places not read since
  const placed = Object.values(item.moves).filter((m) => m.status === "placed");
  const spot = placed.find((m) => m.spot !== null)?.spot;
  if (spot)
    return {
      kind: "spot",
      locationId: spot.locationId,
      label: units.find((u) => u.id === spot.locationId)?.label ?? "",
      row: spot.row,
      col: spot.col,
    };
  // without a spot now (moved off it since, here or anywhere else): the spot it was sent with is free again
  if (placed.length > 0 || [...ids].every((id) => unplaced.some((b) => b.bottleId === id)))
    return { kind: "none" };
  return undefined;
}

/**
 * What the place plan needs of every photo of the batch (scan/batch-places.ts), over the places as read (`units`):
 * an added photo holds the spot its bottles are on now (never the spot of a bottle moved since); one on its way or
 * perhaps added holds the spot it was sent with.
 */
export function planItemsOf(
  batch: Batch,
  units: readonly RackUnit[] = [],
  unplaced: readonly { bottleId: string }[] = [],
): PlanItem[] {
  return batch.items
    .filter((i) => !i.dropped || i.saved || i.mayHaveSaved)
    .map((i) => {
      const fixed = i.saved !== null || i.mayHaveSaved || i.saving;
      const sentAt: PlaceChoice =
        i.sent?.locationId && i.sent.slot
          ? { kind: "spot", locationId: i.sent.locationId, label: "", ...i.sent.slot }
          : { kind: "none" };
      const place: PlaceChoice = !fixed
        ? i.place
        : i.saved
          ? (whereNow(i, units, unplaced) ?? sentAt)
          : sentAt;
      return {
        key: i.key,
        n: i.n,
        quantity: fixed && i.sent ? i.sent.quantity : i.quantity,
        wine: wineKeyOf(effective(batch, i)),
        place,
        fixed,
      };
    });
}

export function stateOf(batch: Batch, item: BatchItem): ItemState {
  if (item.saved) return "saved";
  if (item.saving) return "saving";
  if (item.mayHaveSaved) return item.dropped ? "setAside" : item.unclear ? "unclear" : "unsure";
  if (item.dropped) return "dropped";
  if (item.saveAttempts > 0 && item.saveError) return "notSaved";
  if (item.read !== "read") return item.read;
  if (item.mergedInto && target(batch, item)) return "counted";
  return looked(batch, item) && savable(batch, item) ? "found" : "check";
}

/** Bottles of this photo's wine in the batch: its own and those of the photos that follow it. */
export const countOf = (batch: Batch, item: BatchItem): number =>
  batch.items
    .filter((i) => i.mergedInto === item.key && !i.dropped)
    .reduce((sum, i) => sum + i.quantity, item.quantity);

/** Which wine and vintage a photo is, as far as the person's choice says: for "the same wine twice". */
export function wineKeyOf(item: Pick<BatchItem, "choice" | "year">): string | null {
  const c = item.choice;
  if (!c) return null;
  const wine =
    c.kind === "existing"
      ? `wine:${c.wine.id}`
      : `new:${normalizeText(`${c.wine.producer} ${c.wine.name}`)}|${c.wine.type}`;
  return `${wine}|${item.year ?? "nv"}`;
}

/** An earlier photo of the same wine and year, which this one can be counted with. */
export function sameWineAs(batch: Batch, item: BatchItem): BatchItem | null {
  if (item.mergedInto || item.dropped || item.read !== "read") return null;
  const key = wineKeyOf(item);
  if (!key) return null;
  return (
    batch.items.find(
      (i) =>
        i.n < item.n && !i.dropped && !i.mergedInto && i.read === "read" && wineKeyOf(i) === key,
    ) ?? null
  );
}

/** The person may change this photo's wine, year or count: read, not left out, and no save of it on its way. */
export const editable = (item: BatchItem): boolean =>
  item.read === "read" &&
  item.result !== null &&
  !item.dropped &&
  !item.saving &&
  item.saved === null &&
  !item.mayHaveSaved;

/** Refusals that reading the same photo again cannot change. */
function final(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.code === "CONFLICT" || error.code === "VALIDATION") return true;
  // this photo was read too often in this batch (a plain 429); a limit that may pass pauses the batch instead
  return error.code === "RATE_LIMITED" && !pauses(error);
}

/** A 429 that passes with time (the allowance, a busy database): the batch waits, the photo is kept. */
const pauses = (error: ApiError): boolean =>
  error.code === "RATE_LIMITED" && (error.retryable || error.retryAfterSeconds !== null);

/** A reading the person may ask for again (it may be paid): never after a lost answer. */
export function canReadAgain(item: BatchItem): boolean {
  if (item.dropped || item.photo === null || item.saved || item.saving || item.mayHaveSaved)
    return false;
  if (item.read === "failed") return !final(item.readError);
  return (
    item.read === "read" && item.result?.outcome === "unread" && item.result.reason === "ai-down"
  );
}

/**
 * A photo without an answer that the person can fill in instead (`byHand`): its reading failed, its answer was lost, or it
 * waits for something else than its turn (a limit, the AI's permission, a tap). Not while it is on its way.
 */
export const canFillIn = (batch: Batch, item: BatchItem): boolean =>
  !item.dropped &&
  !item.saved &&
  !item.saving &&
  !item.mayHaveSaved &&
  (item.read === "failed" ||
    item.read === "lost" ||
    item.read === "paused" ||
    item.read === "consent" ||
    (item.read === "waiting" && batch.stop !== null));

/** Not read yet, and waiting for that. */
export const unread = (item: BatchItem): boolean =>
  item.read === "waiting" || item.read === "paused" || item.read === "consent";

/** The full photo is still needed: it has no answer yet, or its answer can be asked again. */
const keepsPhoto = (item: BatchItem): boolean =>
  item.read === "waiting" ||
  item.read === "reading" ||
  item.read === "consent" ||
  item.read === "paused" ||
  item.read === "lost" ||
  canReadAgain(item);

/** A photo that `save` adds: read, a wine chosen (its own or the one it follows), and not saved yet. */
export function savable(batch: Batch, item: BatchItem): boolean {
  if (item.saved || item.saving) return false;
  // may be in the cellar: sent again as it was, whatever became of the photo it followed
  if (item.mayHaveSaved && item.sent) return true;
  if (item.dropped || item.detailsHeld || item.read !== "read" || !item.result) return false;
  const into = target(batch, item);
  if (item.mergedInto && (!into || into.dropped)) return false;
  const wine = effective(batch, item);
  return wine.choice !== null && wine.vintageSet;
}

export interface BatchSummary {
  /** Bottles saved. */
  saved: number;
  /** Photos saved. */
  photos: number;
  /** Different wines among them. */
  wines: number;
  placed: number;
  unplaced: number;
  /** Sent, answer lost: they may be in the cellar. */
  unsure: number;
  /** Such photos the person put aside after a look in the cellar (`setAside`). */
  setAside: number;
  /** Refused by the server: not added. */
  notSaved: number;
  /** Photos not left out and never saved: unread, not chosen, waiting. */
  notAdded: number;
  dropped: number;
}

/** Bottles of a photo given a spot after the add. */
const placedLater = (item: BatchItem): number =>
  Object.values(item.moves).filter((m) => m.status === "placed" && m.spot !== null).length;

/**
 * Where an added photo's bottles are now, from the places read (`GET /racks`) when those know every one of them, so
 * that a placement whose answer was lost but which went through counts as placed; null when they do not (read before
 * the add): the add's answer and the placements since are then all there is (`placedCountsOf`).
 */
export function bottlesNowOf(
  item: BatchItem,
  racks: RackView | undefined,
): {
  placed: number;
  unplaced: number;
  first: { label: string; row: number; col: number } | null;
} | null {
  if (!item.saved || !racks) return null;
  let placed = 0;
  let unplaced = 0;
  let first: { label: string; row: number; col: number } | null = null;
  for (const id of item.saved.bottleIds) {
    const unit = racks.units.find((u) => u.bottles.some((b) => b.bottleId === id));
    const bottle = unit?.bottles.find((b) => b.bottleId === id);
    if (unit && bottle && bottle.row !== null && bottle.col !== null) {
      placed += 1;
      first ??= { label: unit.label, row: bottle.row, col: bottle.col };
    } else if (racks.unplaced.some((b) => b.bottleId === id)) unplaced += 1;
    else return null;
  }
  return { placed, unplaced, first };
}

/** An added photo's bottles with a spot and without one, as its add answered and the placements since say. */
export function placedCountsOf(item: BatchItem): { placed: number; unplaced: number } {
  if (!item.saved) return { placed: 0, unplaced: 0 };
  const later = placedLater(item);
  return {
    placed: Math.min(item.saved.bottleIds.length, item.saved.placed + later),
    unplaced: Math.max(0, item.saved.unplaced - later),
  };
}

export function summaryOf(batch: Batch): BatchSummary {
  const saved = batch.items.filter((i) => i.saved);
  return {
    saved: saved.reduce((sum, i) => sum + i.saved!.bottleIds.length, 0),
    photos: saved.length,
    wines: new Set(saved.map((i) => i.saved!.wine.id)).size,
    placed: saved.reduce((sum, i) => sum + placedCountsOf(i).placed, 0),
    unplaced: saved.reduce((sum, i) => sum + placedCountsOf(i).unplaced, 0),
    unsure: batch.items.filter((i) => !i.saved && i.mayHaveSaved && !i.dropped).length,
    setAside: batch.items.filter((i) => !i.saved && i.mayHaveSaved && i.dropped).length,
    notSaved: batch.items.filter(
      (i) => !i.saved && !i.mayHaveSaved && !i.dropped && i.saveAttempts > 0 && i.saveError,
    ).length,
    notAdded: batch.items.filter(
      (i) => !i.saved && !i.mayHaveSaved && !i.dropped && !(i.saveAttempts > 0 && i.saveError),
    ).length,
    dropped: batch.items.filter((i) => i.dropped && !i.saved && !i.mayHaveSaved).length,
  };
}

/** The counts the server keeps for a finished batch (ScanSessionSummarySchema: counts only). */
export function sessionSummaryOf(batch: Batch): ScanSessionSummary {
  const s = summaryOf(batch);
  const unreadable = batch.items.filter(
    (i) => !i.dropped && (i.read === "failed" || i.read === "lost"),
  ).length;
  return {
    winesAdded: s.wines,
    bottlesAdded: s.saved,
    skipped: s.dropped,
    failed: unreadable + s.notSaved,
    photosContributed: 0,
  };
}

// ---- The store ---------------------------------------------------------------------------------------------------

export interface BatchStore {
  get(): Batch | null;
  subscribe(listener: () => void): () => void;
  set(batch: Batch | null): void;
  /** Changes the batch `id`, if it is still the current one. Answers whether it was. */
  update(id: number, change: (batch: Batch) => Batch): boolean;
  /** Forgets the batch (the wipe list: photo files are the registry's). */
  clear(): void;
}

export function createBatchStore(): BatchStore {
  let current: Batch | null = null;
  const listeners = new Set<() => void>();
  const publish = (batch: Batch | null) => {
    current = batch;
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
    set: publish,
    update(id, change) {
      if (!current || current.id !== id) return false;
      publish(change(current));
      return true;
    },
    clear() {
      if (current) publish(null);
    },
  };
}

// ---- The flow ----------------------------------------------------------------------------------------------------

export type AddResult =
  | { status: "added" }
  | { status: "cancelled" }
  /** The batch holds its most photos (not left out). */
  | { status: "full" }
  | { status: "failed"; error: unknown };

export interface BatchFlow {
  /** The batch of this person in the active household: the one there is, or a new, empty one. */
  begin(userId: string): Batch | null;
  /** Takes or picks a photo, adds it, and reads it when its turn comes. */
  add(source: PhotoSource | Viewfinder): Promise<AddResult>;
  /** Reads a photo again after a certain failure (`canReadAgain`): an explicit tap, as it may be paid. */
  readAgain(key: string): void;
  /** Asks the batch for a lost answer (free). */
  check(key: string): Promise<unknown>;
  /** Goes on after a stop (allowance, consent, connection): the photos kept are read again, lost answers asked. */
  resume(): void;
  /**
   * A photo without an answer (`canFillIn`) is filled in by the person: its review opens empty (scan/by-hand.ts). Sends
   * nothing, now or later: a late answer of it is not looked for any more.
   */
  byHand(key: string): void;
  choose(key: string, choice: WineChoice): void;
  editNew(key: string, fields: DraftFields, record?: UsedRecord | null): void;
  setYear(key: string, year: number | null): void;
  /** How many bottles of this photo, their price and purchase date (features/add/details.ts checks them first). */
  setDetails(
    key: string,
    details: { quantity: number; priceCents: number | null; purchasedAt: string | null },
  ): void;
  /**
   * The count, price or date on screen does not read (yet): `held` keeps the photo out of `save` until `setDetails`
   * gives values that do, or the editor closes (`held` false: the last values that read stay).
   */
  holdDetails(key: string, held: boolean): void;
  /** Counts this photo with the earlier photo of the same wine (`sameWineAs`). */
  merge(key: string): void;
  unmerge(key: string): void;
  /** Leaves a photo out (its files are deleted). Not a photo whose save may have gone through. */
  drop(key: string): Promise<void>;
  /**
   * Puts aside a photo that may have been added and whose refusals will not tell (`unclear`), after the person looked
   * in the cellar: it is not added from this batch, and the summary says it was put aside.
   */
  setAside(key: string): void;
  /** Where this photo's bottles go (`placeChangeable`). */
  setPlaceFor(key: string, place: PlaceChoice): void;
  /** The shortcut "Put all in…": this choice for every photo whose place may still change. */
  setPlaceForAll(place: PlaceChoice): void;
  /**
   * The person checked this photo and says it is right: it is ready to be added. `acceptShown`: the tap was on its
   * card, which showed the wine accepted when none was chosen yet (`quickLookOf`). Not for a counted photo.
   */
  confirm(key: string, acceptShown?: boolean): void;
  /**
   * Adds every photo that is ready (`ready`), one after another, each on the place planned for it over `units`
   * (`GET /racks` as the screen has it, `readAt` telling that read from the next; scan/batch-places.ts). A photo that
   * would go to another place than the screen showed waits for the next press. A retry sends the same keys.
   */
  save(places?: RackView | readonly RackUnit[], readAt?: number): Promise<void>;
  /**
   * Gives a bottle of an added photo a spot, or none, afterwards (`PATCH /bottles/:id`). `readAt`: the read of the places
   * the spot was picked from.
   */
  placeBottle(key: string, bottleId: string, to: Spot | null, readAt?: number): Promise<void>;
  /**
   * Ends the batch: tells the server what it came to (best effort), forgets it and deletes its files. False, and
   * nothing is done, while it is being added or a photo is on its way into it.
   */
  end(): Promise<boolean>;
  /** What of this person's batch is on the device, to go on with: none while there is one with photos in memory. */
  kept(): Promise<KeptAnswer>;
  /** They read that their batch is gone (`kept` answered `gone`): it is not said again. */
  told(): Promise<void>;
  /**
   * What is neither added nor left out of this person's batch in this household, in memory or on the device: it would be
   * lost by leaving that household, or by making another one active. Null: nothing.
   */
  unfinished(householdId: string): Promise<Unfinished | null>;
  /**
   * Deletes that batch and no other: they left the household, or made another one active, after they were warned of it
   * (`unfinished`). One begun since, or another person's, stays.
   */
  abandon(which: Unfinished): Promise<void>;
  /** Goes on with it: it is the batch now. `damaged`: photos of it that could not be read. Null: there is none. */
  open(): Promise<{ damaged: number } | null>;
  /** Deletes it, not opened: chosen by the person, or read by them that it is of another household. Rejects when anything of it may still be there. */
  discardKept(): Promise<void>;
  /** The app left the foreground (the phone was locked, too), or is back: what that cut off goes on by itself. */
  away(): void;
  back(): void;
  /** Things may be sent again: there is a connection. What the lack of it stopped goes on by itself. */
  online(): void;
  /** As the single scan's (scan/flow.ts): a batch of anyone or any household else is dropped, files included. */
  scopeChanged(userId: string | null, householdId: string | null | undefined): Promise<boolean>;
}

/** A withdrawal was tapped after the gate let the photo through: it is not sent. */
class WithdrawnMeanwhileError extends Error {
  constructor() {
    super("The consent was withdrawn meanwhile.");
    this.name = "WithdrawnMeanwhileError";
  }
}

/** The batch a step worked for is gone (ended, dropped, wiped): the step stops. */
class BatchGoneError extends Error {
  constructor() {
    super("The batch was ended.");
    this.name = "BatchGoneError";
  }
}

/** The server refused to start a batch for this household. */
class BatchRefusedError extends Error {
  constructor() {
    super("This household may not scan a batch.");
    this.name = "BatchRefusedError";
  }
}

/** The device could not note that a photo is being read: it was not sent. */
class NotNotedError extends Error {
  constructor() {
    super("The device could not note that the photo is being read.");
    this.name = "NotNotedError";
  }
}

/** CELLR was not reached before the photo left (no batch, no connection, consent not known): nothing was sent. */
class BatchUnreachedError extends Error {
  readonly reason: unknown;
  constructor(reason: unknown) {
    super("The photo was not sent.");
    this.name = "BatchUnreachedError";
    this.reason = reason;
  }
}
/** For the question before a photo is sent. Only when CELLR was not reached: a refusal stays what it is. */
const notAsked = (error: unknown): never => {
  throw readMayHaveReached(error) ? new BatchUnreachedError(error) : error;
};

/**
 * How long after a lost answer the server's batch must still not know a photo before it counts as never received: a
 * look sooner may come before the server noted it.
 */
export const SETTLE_MS = 15_000;
/** How long after its answer was lost a photo may still be being read by the server. */
export const READING_AT_MOST_MS = 90_000;
/** How long after its answer was lost an add may still be on its way: the longest the server lets `POST /bottles` run. */
export const ADDING_AT_MOST_MS = 300_000;

/** The server's "that spot was just taken": a 409 of that kind only (another 409 says something else). */
const spotTaken = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.code === "CONFLICT" &&
  knownMessage(error.serverMessage) === "spotTaken";

/**
 * What the server says is not there any more: the whole place (somebody deleted it: 404) or the spot in it (it was made
 * smaller: 422). Not "taken": no retry finds it again, so nothing is sent there any more. Null for any other refusal.
 */
export function placeGone(error: unknown): "place" | "spot" | null {
  if (!(error instanceof ApiError)) return null;
  const why = knownMessage(error.serverMessage);
  return why === "placeMissing" ? "place" : why === "spotMissing" ? "spot" : null;
}

/**
 * Whether a photo still goes where the screen showed it at the press: the same place, with as many bottles on a spot.
 * The places are read again during a run, and planned over them a photo may get another one: that is shown first.
 */
const asShown = (shown: PlannedPlace | undefined, now: PlannedPlace | undefined): boolean =>
  shown?.kind === "placed" && now?.kind === "placed"
    ? shown.locationId === now.locationId && shown.unplaced === now.unplaced
    : shown?.kind === now?.kind;

/** Another place was chosen: a refusal that was only about the old one is no longer what is wrong with the photo. */
const placedAnew = (item: BatchItem, place: PlaceChoice): Partial<BatchItem> => ({
  place,
  ...(spotTaken(item.saveError) || placeGone(item.saveError) ? { saveError: null } : {}),
});

/** The places as `save` is given them: `GET /racks` as the screen has it, or only its places (tests, older callers). */
const placesOf = (
  places: RackView | readonly RackUnit[],
): { units: readonly RackUnit[]; unplaced: readonly { bottleId: string }[] } =>
  Array.isArray(places)
    ? { units: places as readonly RackUnit[], unplaced: [] }
    : { units: (places as RackView).units, unplaced: (places as RackView).unplaced };

/** What the server says of a key whose bottles were removed since. */
const addedAndGone = () =>
  new ApiError(
    "CONFLICT",
    "These bottles were already added, and they are no longer in the cellar.",
    false,
    null,
    409,
  );

/** A refusal a retry of the same body will meet again: the thing is not there, the body is refused, a conflict. */
const refusedForGood = (error: unknown): boolean =>
  error instanceof ApiError &&
  !mayHaveHappened(error) && // the hosting platform's 404 says nothing about the bottles
  (error.status === 404 || error.status === 409 || error.status === 422);

/** A save whose answer was not a refusal (no answer, a server error): it may have gone through. */
const saveMayHaveReached = (error: unknown): boolean =>
  mayHaveHappened(error) ||
  !(error instanceof ApiError && error.status !== null && error.status < 500);

const urisOf = (item: BatchItem): string[] =>
  [item.photo?.uri, item.photo?.thumbUri, item.thumbUri].filter(
    (u, i, all): u is string => typeof u === "string" && !isKept(u) && all.indexOf(u) === i,
  );

export function createBatchFlow(deps: {
  api: ApiClient;
  store: BatchStore;
  camera: Camera;
  files: PhotoFiles & { forget(photo: LocalPhoto | readonly string[]): Promise<void> };
  /** A new UUID: a photo's key. */
  newKey: () => string;
  currentUser: () => string | null;
  /** The household active now (`GET /me`), undefined while not known. */
  currentHousehold?: () => string | null | undefined;
  /** Asked before every photo is sent to be read. Without it, photos are always sent. */
  consent?: AiConsentGate;
  /** Keeps the batch on the device. Without it, it lives in memory only. */
  kept?: KeptBatches;
  /** Told when bottles were saved, within the session that saved them. */
  changed?: (userId: string) => void;
  /** The batch in memory is one of another household now, and waits on the device until this person was told. */
  waits?: (userId: string) => void;
  /** The clock (ms), for when the allowance lets the batch go on. */
  now?: () => number;
  /** How long this launch has been running (ms): a clock that is changed does not touch it (features/import/marks.ts). */
  running?: () => number;
  /** Nothing may be sent now (offline/connection.ts): `online` tells when that is over. */
  offline?: () => boolean;
  /** Runs `run` in `ms` (the second look at a lost answer). */
  later?: (run: () => void, ms: number) => void;
}): BatchFlow {
  const { api, store, camera, files, newKey, currentUser, kept } = deps;
  const now = deps.now ?? (() => Date.now());
  const running = deps.running ?? sinceLaunch;
  const offline = deps.offline ?? (() => false);
  const later = deps.later ?? ((run: () => void, ms: number) => void setTimeout(run, ms));
  let nextId = 1;
  /** Moved on whenever a batch ends: a photo still being taken for it is thrown away. */
  let epoch = 0;
  let pumping = false;
  /** Photos with a look at their lost answer planned: one at a time per photo, however often "Ask again" is tapped. */
  const looks = new Set<string>();
  /** A free look at a lost answer (`check`) in `ms`; never a reading. */
  const lookLater = (key: string, ms: number) => {
    if (looks.has(key)) return;
    looks.add(key);
    later(() => {
      looks.delete(key);
      void check(key);
    }, ms);
  };
  /** A batch start on its way, shared by the photos that wait for it. */
  let starting: { batch: number; promise: Promise<string | null> } | null = null;

  const foreign = (batch: Batch) => {
    if (!deps.currentHousehold) return false;
    const active = deps.currentHousehold();
    return active !== undefined && active !== batch.householdId;
  };

  async function dropBatch(batch: Batch) {
    // the batch as it is now, not as a step saw it: photos taken since are its too, and their files go with it
    const current = store.get();
    if (current?.id !== batch.id) return;
    epoch += 1;
    // of another household now: what the device has of it waits there until the person was told
    if (currentUser() === current.userId && foreign(current)) {
      kept?.leave();
      deps.waits?.(current.userId);
    }
    store.set(null);
    for (const item of current.items) await files.forget(urisOf(item));
  }

  /** After every wait: a batch ended or dropped meanwhile does nothing more, nor one of another household. */
  const ensure = (batch: Batch) => {
    const current = store.get();
    if (current?.id === batch.id && foreign(current)) void dropBatch(current);
    if (store.get()?.id !== batch.id) throw new BatchGoneError();
  };
  /**
   * Every request of a batch: stopped before it leaves when the batch is gone, and naming the household the batch
   * began in (api/household-header.ts), so that the server refuses it rather than saving it in another one.
   */
  const meantFor = (batch: Batch) => (batch.householdId ? { household: batch.householdId } : {});
  const requestFor = (batch: Batch): RequestOptions => ({
    beforeSend: () => ensure(batch),
    ...meantFor(batch),
  });

  const itemOf = (batch: Batch, key: string): BatchItem | null =>
    store.get()?.id === batch.id ? (store.get()!.items.find((i) => i.key === key) ?? null) : null;
  const patch = (batch: Batch, key: string, change: Partial<BatchItem>) =>
    store.update(batch.id, (b) => ({
      ...b,
      items: b.items.map((i) => (i.key === key ? { ...i, ...change } : i)),
    }));
  const patchBatch = (batch: Batch, change: Partial<Batch>) =>
    store.update(batch.id, (b) => ({ ...b, ...change }));
  /** A place or spot the server said is gone: not planned or offered again (scan/batch-places.ts, `placesLeft`). */
  const remember = (batch: Batch, lost: LostPlace) =>
    store.update(batch.id, (b) => ({ ...b, lost: [...(b.lost ?? []), lost] }));

  /** Deletes the full photo of an item that cannot be read again; the small copy stays for the list. */
  async function releasePhoto(batch: Batch, key: string) {
    const item = itemOf(batch, key);
    if (!item?.photo || keepsPhoto(item)) return;
    const { uri } = item.photo;
    patch(batch, key, { photo: null });
    if (!isKept(uri)) await files.forget([uri]);
  }

  /** The answer of a photo, applied to it (also one asked back from the batch). */
  function apply(batch: Batch, key: string, result: ScanResult) {
    if (result.outcome === "unread" && result.reason === "consent") {
      patch(batch, key, { read: "consent", readError: null });
      patchBatch(batch, { stop: { reason: "consent" } });
      return;
    }
    if (result.outcome === "unread" && result.reason === "budget") {
      patch(batch, key, { read: "paused", readError: null });
      patchBatch(batch, { stop: { reason: "budget", share: result.share ?? null, since: now() } });
      return;
    }
    if (result.outcome === "unread" && result.reason === "limit") {
      const wait = result.limit?.retryAfterSeconds ?? null;
      patch(batch, key, { read: "paused", readError: null });
      patchBatch(batch, {
        stop: { reason: "limit", until: wait === null ? null : now() + wait * 1000 },
      });
      return;
    }
    const review = reviewOf(result);
    patch(batch, key, {
      read: "read",
      result,
      readError: null,
      choice: defaultChoice(result),
      fields: review.start,
      record: null,
      editingNew: review.startsNew,
      year: yearOf(result.facts),
      vintageSet: yearOf(result.facts) !== null || result.facts?.nonVintage === true,
    });
    void releasePhoto(batch, key);
  }

  /** How many photos a batch of the server's holds. */
  let perSession: number = SCAN_BATCH_LIMIT;
  /** The server's batch has all its photos: the next one starts another. Those left out count, as the server read them. */
  const sessionFull = ({ sessionId, items }: Batch) =>
    typeof sessionId === "string" &&
    (sessionId === fullThere || items.filter((i) => i.sentIn === sessionId).length >= perSession);
  /** The server's batch that is full by its own count, while it may not be replaced yet. */
  let fullThere: string | null = null;
  /**
   * Starting another batch ends the one before it, and an answer that comes in after that is not kept. So it waits while a
   * photo sent in it may still be being read: its answer was lost a moment ago.
   */
  const mayStillAnswer = ({ sessionId, items }: Batch) =>
    items.some(
      (i) =>
        i.read === "lost" &&
        i.sentIn === sessionId &&
        running() - (i.lostAt ?? 0) < READING_AT_MOST_MS,
    );

  /** The server's batch, started with the first photo that is sent, and another one each time it is full. */
  function ensureSession(batch: Batch): Promise<string | null> {
    const current = store.get();
    if (current?.id === batch.id && current.sessionId !== undefined && !sessionFull(current))
      return Promise.resolve(current.sessionId);
    if (starting?.batch === batch.id) return starting.promise;
    const promise = (async () => {
      try {
        const started = await startScanSession(api, requestFor(batch));
        ensure(batch);
        const id = started.session?.id ?? null;
        if (started.session) perSession = Math.min(started.session.limit, SCAN_BATCH_LIMIT);
        patchBatch(batch, { sessionId: id });
        return id;
      } catch (error) {
        if (error instanceof BatchGoneError || error instanceof PersonChangedError) throw error;
        if (error instanceof ApiError && error.code === "FORBIDDEN") throw new BatchRefusedError();
        throw new BatchUnreachedError(error);
      } finally {
        starting = null;
      }
    })();
    starting = { batch: batch.id, promise };
    return promise;
  }

  async function readItem(batch: Batch, key: string) {
    // `sentIn` null: not sent (this time)
    patch(batch, key, { read: "reading", readError: null, sentIn: null });
    const userId = batch.userId;
    const consent = deps.consent;
    const since = consent?.withdrawals?.(userId);
    try {
      if (consent) {
        const answer = await Promise.resolve(consent.beforeSendingPhoto(userId)).catch(notAsked);
        ensure(batch);
        if (answer !== "granted") {
          patch(batch, key, { read: "consent" });
          patchBatch(batch, { stop: { reason: "consent" } });
          return;
        }
      }
      const sessionId = await ensureSession(batch);
      if (!itemOf(batch, key)?.photo) throw new BatchGoneError();
      const bytes = (uri: string) => (kept && isKept(uri) ? kept.read(uri) : files.read(uri));
      const send = async (id: string | null) => {
        // where its answer is asked if it is lost (also after the batch was replaced, or the app was closed)
        patch(batch, key, { sentIn: id });
        if (kept && !(await kept.beforeReading(key))) throw new NotNotedError();
        ensure(batch);
        const photo = itemOf(batch, key)?.photo; // where it lies now
        if (!photo) throw new BatchGoneError();
        return scanLabel(api, photo, bytes, {
          session: id ? { sessionId: id, sessionItem: key } : null,
          ...meantFor(batch),
          beforeSend: () => {
            ensure(batch);
            if (itemOf(batch, key)?.dropped !== false) throw new BatchGoneError();
            if (since !== undefined && consent?.withdrawals?.(userId) !== since)
              throw new WithdrawnMeanwhileError();
          },
        }).catch((error: unknown) => {
          // refused on this phone (no connection): certain that it never left
          throw error instanceof NotSentError ? new BatchUnreachedError(error) : error;
        });
      };
      let result: ScanResult;
      try {
        result = await send(sessionId);
      } catch (error) {
        // The batch ended meanwhile (expired, replaced), or is full by the server's count, which knows of photos left out
        // before the app was closed: nothing was read. A new one, and this photo once more.
        if (!sessionId || !(error instanceof ApiError)) throw error;
        if (error.code !== "NOT_FOUND" && error.code !== "CONFLICT") throw error;
        const latest = store.get();
        if (error.code === "CONFLICT" && latest?.id === batch.id && mayStillAnswer(latest)) {
          // full, and still open: not ended while the answer to another photo in it may come (`pump` waits)
          fullThere = sessionId;
          patch(batch, key, { read: "waiting", sentIn: null });
          return;
        }
        patch(batch, key, { sentIn: null });
        patchBatch(batch, { sessionId: undefined });
        result = await send(await ensureSession(batch));
      }
      ensure(batch);
      apply(batch, key, result);
    } catch (error) {
      if (error instanceof BatchGoneError) return;
      if (error instanceof PersonChangedError) return dropBatch(batch);
      if (store.get()?.id !== batch.id) return;
      if (error instanceof WithdrawnMeanwhileError) {
        patch(batch, key, { read: "consent" });
        patchBatch(batch, { stop: { reason: "consent" } });
      } else if (error instanceof BatchRefusedError) {
        patch(batch, key, { read: "waiting" });
        patchBatch(batch, { stop: { reason: "refused" } });
      } else if (error instanceof NotNotedError) {
        patch(batch, key, { read: "waiting", sentIn: null });
        patchBatch(batch, { stop: { reason: "device" } });
      } else if (error instanceof BatchUnreachedError) {
        patch(batch, key, { read: "waiting", readError: error.reason, sentIn: null });
        patchBatch(batch, { stop: { reason: "unreached" } });
      } else if (readMayHaveReached(error)) {
        // Sent, perhaps read and paid for: never read again. Its answer is asked from the batch instead, and the
        // batch waits for the person (a connection that dropped would otherwise reach every photo the same way).
        patch(batch, key, { read: "lost", readError: error, lostAt: running() });
        patchBatch(batch, { stop: { reason: "unreached" } });
        void check(key);
      } else if (error instanceof ApiError && pauses(error)) {
        // the photo waits with the others; a 429 without a time goes on when the person taps
        const wait = error.retryAfterSeconds;
        patch(batch, key, { read: "paused", readError: error });
        patchBatch(batch, {
          stop: { reason: "limit", until: wait === null ? null : now() + wait * 1000 },
        });
      } else if (error instanceof ApiError && error.code === "STORAGE_FULL") {
        // The household's photos are full: refused before any reading (nothing paid), and no next photo would be
        // kept either. This one waits with the others, what was read stays, and the batch stops until the person taps.
        patch(batch, key, { read: "paused", readError: error });
        patchBatch(batch, { stop: { reason: "storage" } });
      } else {
        patch(batch, key, { read: "failed", readError: error });
        void releasePhoto(batch, key);
      }
    }
  }

  let front = true;
  /** How often the app went away, or a connection came back. */
  let absences = 0;
  /**
   * The batch whose reading stopped because the app was away (iOS cuts off what is on its way when the phone is locked) or
   * had no connection.
   */
  let cut: number | null = null;
  /**
   * Goes on after that, once the app is back and there is a connection. A photo that was on its way is a lost answer: the
   * server is asked for it first, for free, and only when it answers do the others follow. So nothing is read twice, and
   * without a connection it stops as always. What stopped for another reason waits for a tap.
   */
  async function goOnAfterAbsence(): Promise<void> {
    const batch = store.get();
    // not while bottles are added: `save` asks again when it is done
    if (!front || offline() || store.get()?.saving || cut === null) return;
    const [id, before] = [cut, absences];
    cut = null;
    const stopped = () => store.get()?.id === id && store.get()?.stop?.reason === "unreached";
    if (!batch || !stopped()) return;
    const lost = batch.items.filter((i) => i.read === "lost" && !i.dropped);
    if (lost.some((i) => !i.sentIn)) return; // cannot be asked: the person decides
    const last = lost.sort((a, b) => (b.lostAt ?? 0) - (a.lostAt ?? 0))[0];
    if (last && !(await check(last.key))) {
      if (absences === before) return;
      cut = id; // away again meanwhile
      return goOnAfterAbsence();
    }
    if (!stopped()) return;
    if (!store.get()?.saving) return resume();
    cut = id;
  }

  /** Reads the waiting photos, one at a time, until none waits or the batch stops. */
  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      for (;;) {
        const batch = store.get();
        if (!batch || batch.stop) return;
        if (foreign(batch)) return void (await dropBatch(batch));
        const before = absences;
        const noteCut = () => {
          const away = !front || absences !== before;
          if (away && store.get()?.stop?.reason === "unreached") cut = batch.id;
        };
        const next = batch.items.find((i) => !i.dropped && i.read === "waiting");
        if (!next) return;
        if (unasked === batch.id) {
          // it may have been read, and its bottles added, after this batch was kept
          const why = await askAdds();
          if (unasked === batch.id) patchBatch(batch, { stop: { reason: why ?? "unreached" } });
          noteCut();
          continue;
        }
        if (sessionFull(batch) && mayStillAnswer(batch)) {
          later(() => void pump(), SETTLE_MS);
          return;
        }
        await readItem(batch, next.key);
        noteCut();
      }
    } finally {
      pumping = false;
      void goOnAfterAbsence();
    }
  }

  function resume() {
    const batch = store.get();
    if (!batch) return;
    store.update(batch.id, (b) => ({
      ...b,
      stop: null,
      items: b.items.map((i) =>
        i.read === "paused" || i.read === "consent" ? { ...i, read: "waiting" } : i,
      ),
    }));
    for (const item of batch.items) if (item.read === "lost") void check(item.key);
    void askAdds();
    void pump();
  }

  /** Asks for a lost answer, for free. Answers whether the server was heard. */
  async function check(key: string): Promise<boolean> {
    const batch = store.get();
    const item = batch?.items.find((i) => i.key === key);
    // asked in the batch it was sent in: a batch started since does not know it
    if (!batch || !item || item.read !== "lost" || !item.sentIn) return true;
    try {
      const answer = await fetchSessionItems(api, item.sentIn, requestFor(batch));
      ensure(batch);
      const latest = itemOf(batch, key);
      if (latest?.read !== "lost") return true;
      const known = answer.items.find((i) => i.item === key);
      if (known?.result) {
        apply(batch, key, known.result);
        return true;
      }
      if (!known && answer.pending === 0) {
        // The server does not know the photo, and nothing is on its way. A look right after the loss may come before
        // the server noted it: only a look a while later counts, and one is made by itself.
        const waited = running() - (latest.lostAt ?? running());
        if (waited < SETTLE_MS) lookLater(key, SETTLE_MS - waited);
        // It was not read: it may be read again, by a tap (`readAgain`).
        else patch(batch, key, { read: "failed", readError: latest.readError ?? null });
        return true;
      }
      // Its answer may still come (the server has readings on their way): looked at again by itself, for free.
      if (answer.pending > 0) lookLater(key, SETTLE_MS);
      // Otherwise it was read and its answer not kept: it stays lost. So does a photo whose batch the server no longer
      // answers for (an error below): never read twice.
      return true;
    } catch (error) {
      if (error instanceof PersonChangedError) await dropBatch(batch);
      // Unreachable, or the batch is gone: the answer cannot be asked now; the item stays as it is.
      return !readMayHaveReached(error);
    }
  }

  /** The opened batch whose adds the server did not tell of yet. */
  let unasked: number | null = null;
  /** Why it is still not known: nothing was heard of the server, or it would not say. */
  type NotTold = "unreached" | "unchecked";
  let asking: { id: number; done: Promise<NotTold | null> } | null = null;
  /**
   * Which photos of a batch opened again have their bottles in: an add that arrived right before the app was closed, or
   * all that was done since the back-up this phone was put back from. Until it is known no photo is read (`pump`); adding
   * one goes on, as its key answers what it added.
   */
  function askAdds(): Promise<NotTold | null> {
    const batch = store.get();
    if (!batch || batch.id !== unasked) return Promise.resolve(null);
    if (asking?.id !== batch.id) {
      const mine = { id: batch.id, done: Promise.resolve<NotTold | null>(null) };
      asking = mine;
      mine.done = askAddsOf(batch).finally(() => {
        if (asking === mine) asking = null;
      });
    }
    return asking!.done;
  }
  async function askAddsOf(batch: Batch): Promise<NotTold | null> {
    const open = (i: BatchItem) => !i.saved && !i.saving && !i.dropped;
    const keys = batch.items.filter(open).map((i) => i.key);
    if (keys.length === 0) {
      unasked = null;
      return null;
    }
    const generation = api.generation();
    try {
      const adds = await lookupAdds(api, keys, requestFor(batch));
      ensure(batch);
      for (const { key, result } of adds) {
        const item = itemOf(batch, key);
        if (!item || !open(item)) continue;
        // there is nothing left to read it for, whatever this phone still knows of it
        const read = { read: "read", readError: null } as const;
        if (result)
          patch(batch, key, { ...read, saved: result, mayHaveSaved: false, unclear: false });
        // added, and removed from the cellar since: its key adds nothing any more
        else
          patch(batch, key, {
            ...read,
            mayHaveSaved: true,
            unclear: true,
            saveError: addedAndGone(),
          });
        await releasePhoto(batch, key);
      }
      if (unasked === batch.id) unasked = null;
      store.update(batch.id, (b) =>
        b.stop?.reason === "resumed" && !b.items.some((i) => !i.dropped && unread(i))
          ? { ...b, stop: null }
          : b,
      );
      if (adds.some((add) => add.result) && api.generation() === generation)
        deps.changed?.(batch.userId);
      return null;
    } catch (error) {
      if (error instanceof PersonChangedError) await dropBatch(batch);
      const status = error instanceof ApiError ? error.status : null;
      // a server that does not know the question has no other answer to wait for
      if (status === 404 && unasked === batch.id) unasked = null;
      return status !== null && status < 500 ? "unchecked" : "unreached";
    }
  }

  let opening: Promise<{ damaged: number } | null> | null = null;
  async function openKept() {
    if (!kept || store.get()?.items.length) return null;
    const id = nextId++;
    const opened = await kept.open(id);
    if (!opened) return null;
    if (!opened.adopt()) {
      for (const item of opened.batch.items) await files.forget(urisOf(item));
      return null;
    }
    unasked = id;
    void askAdds();
    for (const item of opened.batch.items) if (item.read === "lost") void check(item.key);
    return { damaged: opened.damaged };
  }

  /** Changes an item the person may change (`editable`). */
  const edit = (key: string, change: (item: BatchItem) => Partial<BatchItem> | null) => {
    const batch = store.get();
    const item = batch?.items.find((i) => i.key === key);
    // nothing of a photo changes while adding runs: what the button counted is what is sent
    if (!batch || !item || !editable(item) || batch.saving) return;
    const next = change(item);
    if (next) patch(batch, key, { ...next, saveError: null });
  };

  return {
    begin(userId) {
      const current = store.get();
      const householdId = deps.currentHousehold ? deps.currentHousehold() : null;
      if (householdId === undefined || currentUser() !== userId) return null;
      if (current && current.userId === userId && current.householdId === householdId)
        return current;
      if (current) void dropBatch(current);
      const batch: Batch = {
        id: nextId++,
        userId,
        householdId,
        sessionId: undefined,
        items: [],
        counter: 0,
        limit: BATCH_LIMIT,
        stop: null,
        kept: null,
        saving: false,
        preparing: 0,
      };
      store.set(batch);
      return batch;
    },

    async add(source) {
      const batch = store.get();
      if (!batch || batch.saving) return { status: "cancelled" };
      const active = (b: Batch) => b.items.filter((i) => !i.dropped).length;
      if (active(batch) >= batch.limit) return { status: "full" };
      const started = epoch;
      let counted = false;
      const count = (coming: boolean) => {
        if (counted === coming) return;
        counted = coming;
        store.update(batch.id, (b) => ({ ...b, preparing: b.preparing + (coming ? 1 : -1) }));
      };
      // the viewfinder's from the press; the library's once chosen, as someone may look around in it for long
      if (typeof source !== "string") count(true);
      let photo: LocalPhoto | null;
      try {
        photo = await camera.take(source, () => count(true));
      } catch (error) {
        count(false);
        return { status: "failed", error };
      }
      if (!photo) {
        count(false);
        return { status: "cancelled" };
      }
      const latest = store.get();
      if (
        started !== epoch ||
        latest?.id !== batch.id ||
        currentUser() !== batch.userId ||
        foreign(latest)
      ) {
        // ended, dropped, signed out or another household meanwhile: this photo is nobody's, and nothing is sent
        count(false);
        await files.forget(photo);
        return { status: "cancelled" };
      }
      if (active(latest) >= latest.limit || latest.saving) {
        count(false);
        await files.forget(photo);
        return { status: latest.saving ? "cancelled" : "full" };
      }
      const item = newItem(newKey(), latest.counter + 1, photo);
      store.update(latest.id, (b) => ({ ...b, counter: item.n, items: [...b.items, item] }));
      count(false); // it is in the batch first: at no moment is it neither
      void pump();
      return { status: "added" };
    },

    readAgain(key) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      if (!batch || !item || !canReadAgain(item)) return;
      patch(batch, key, {
        read: "waiting",
        result: null,
        readError: null,
        choice: null,
        vintageSet: false,
        mergedInto: null,
        // a new reading starts the review afresh: nothing of the old one holds it, nor confirms it
        detailsHeld: false,
        confirmed: false,
      });
      // photos that followed this one's wine stand on their own again
      store.update(batch.id, (b) => ({
        ...b,
        items: b.items.map((i) => (i.mergedInto === key ? { ...i, mergedInto: null } : i)),
      }));
      void pump();
    },

    check,

    resume,
    away() {
      front = false;
      absences += 1;
    },
    back() {
      front = true;
      void goOnAfterAbsence();
    },
    online() {
      absences += 1;
      const batch = store.get();
      if (batch?.stop?.reason === "unreached") cut = batch.id;
      void goOnAfterAbsence();
    },

    byHand(key) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      if (!batch || !item || batch.saving || !canFillIn(batch, item)) return;
      patch(batch, key, {
        read: "read",
        readError: null,
        result: BY_HAND,
        choice: null,
        fields: EMPTY_FIELDS,
        record: null,
        editingNew: true,
        year: null,
        vintageSet: false,
        confirmed: false,
      });
      // nothing is left to read of a batch that was opened again: its question goes
      store.update(batch.id, (b) =>
        b.stop?.reason === "resumed" && !b.items.some((i) => !i.dropped && unread(i))
          ? { ...b, stop: null }
          : b,
      );
      void releasePhoto(batch, key);
    },

    choose(key, choice) {
      edit(key, (item) =>
        item.createdWine ? null : { choice, editingNew: choice.kind === "new" },
      );
    },

    editNew(key, fields, given) {
      edit(key, (item) => {
        if (item.createdWine) return null;
        const record = recordAfter(item.record, item.fields, fields, given);
        const wine = newWineOf(fields, record);
        return {
          fields,
          record,
          editingNew: true,
          choice: wine ? { kind: "new", wine } : null,
        };
      });
    },

    setYear(key, year) {
      edit(key, () => {
        const parsed = VintageYearSchema.safeParse(year);
        return parsed.success ? { year: parsed.data, vintageSet: true } : null;
      });
    },

    setDetails(key, details) {
      edit(key, () =>
        Number.isInteger(details.quantity) &&
        details.quantity >= 1 &&
        details.quantity <= MAX_BOTTLES_PER_ADD
          ? {
              quantity: details.quantity,
              priceCents: details.priceCents,
              purchasedAt: details.purchasedAt,
              detailsHeld: false,
            }
          : null,
      );
    },

    holdDetails(key, held) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      if (!batch || !item || !editable(item) || item.detailsHeld === held) return;
      patch(batch, key, { detailsHeld: held });
    },

    merge(key) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      if (!batch || !item || !editable(item) || item.mergedInto || batch.saving) return;
      const into = sameWineAs(batch, item);
      if (!into) return;
      // what followed this photo follows the earlier one now: a count is never a chain
      store.update(batch.id, (b) => ({
        ...b,
        items: b.items.map((i) =>
          i.key === key || i.mergedInto === key ? { ...i, mergedInto: into.key } : i,
        ),
      }));
    },

    unmerge(key) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      if (!batch || !item?.mergedInto || !editable(item) || batch.saving) return;
      // its own reading again: it needs its own look, whatever was confirmed while it was counted
      patch(batch, key, { mergedInto: null, confirmed: false });
    },

    setAside(key) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      if (!batch || !item || batch.saving || !item.unclear || item.dropped || item.saved) return;
      // its photos stay until the batch ends (the card still shows it); the photos counted with it are their own
      store.update(batch.id, (b) => ({
        ...b,
        items: b.items.map((i) =>
          i.key === key
            ? { ...i, dropped: true }
            : i.mergedInto === key
              ? { ...i, mergedInto: null, confirmed: false }
              : i,
        ),
      }));
    },

    async drop(key) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      if (
        !batch ||
        !item ||
        batch.saving ||
        item.dropped ||
        item.saved ||
        item.saving ||
        item.mayHaveSaved
      )
        return;
      store.update(batch.id, (b) => ({
        ...b,
        items: b.items.map((i) =>
          i.key === key
            ? { ...i, dropped: true, photo: null }
            : i.mergedInto === key
              ? { ...i, mergedInto: null }
              : i,
        ),
      }));
      await files.forget(urisOf(item));
    },

    setPlaceFor(key, place) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      if (!batch || !item || !placeChangeable(item) || batch.saving) return;
      patch(batch, key, placedAnew(item, place));
    },

    setPlaceForAll(place) {
      const batch = store.get();
      if (!batch || batch.saving) return;
      store.update(batch.id, (b) => ({
        ...b,
        items: b.items.map((i) => (placeChangeable(i) ? { ...i, ...placedAnew(i, place) } : i)),
      }));
    },

    confirm(key, acceptShown = false) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      // a counted photo follows its first photo's look (`looked`): there is nothing of its own to confirm
      if (!batch || !item || !editable(item) || item.mergedInto || item.detailsHeld || batch.saving)
        return;
      // the wine its card showed (`quickLookOf`), accepted only when the tap was on that card
      const quick = acceptShown && !item.choice ? quickLookOf(item).wine : null;
      const choice = quick ? quick.choice : item.choice;
      if (!savable(batch, { ...item, choice })) return;
      patch(batch, key, {
        confirmed: true,
        ...(quick ? { choice, editingNew: choice?.kind === "new" } : {}),
      });
    },

    async placeBottle(key, bottleId, to, readAt = 0) {
      const batch = store.get();
      const item = batch?.items.find((i) => i.key === key);
      if (!batch || !item?.saved?.bottleIds.includes(bottleId)) return;
      if (item.moves[bottleId]?.status === "moving") return;
      const setMove = (move: BottleMove) =>
        store.update(batch.id, (b) => ({
          ...b,
          items: b.items.map((i) =>
            i.key === key ? { ...i, moves: { ...i.moves, [bottleId]: move } } : i,
          ),
        }));
      setMove({ status: "moving", spot: to });
      const generation = api.generation();
      try {
        // the same move again is harmless, so a lost answer is simply tried again by the person
        await moveBottleTo(api, bottleId, to ?? NO_PLACE, requestFor(batch));
        ensure(batch);
        setMove({ status: "placed", spot: to });
        if (api.generation() === generation) deps.changed?.(batch.userId);
      } catch (error) {
        if (error instanceof BatchGoneError) return;
        if (error instanceof PersonChangedError) return dropBatch(batch);
        const gone = to && placeGone(error);
        if (gone) {
          const { locationId, row, col } = to;
          remember(
            batch,
            gone === "place"
              ? { locationId, slot: null }
              : { locationId, slot: { row, col }, readAt },
          );
        }
        setMove({ status: "failed", spot: to, error });
      }
    },

    async save(places = [], readAt = 0) {
      const batch = store.get();
      if (!batch || batch.saving || batch.preparing > 0) return;
      if (foreign(batch)) return dropBatch(batch);
      let view = placesOf(places);
      // The places, planned over every photo still to be added: what the screen showed is what is sent.
      const planItems = planItemsOf(batch, view.units, view.unplaced);
      const shown = planPlaces(planItems, placesLeft(view.units, batch.lost, readAt));
      let plan = shown;
      /** `view` was read during this run, not by the screen. */
      let readHere = false;
      /** The rest, planned again over the places as they are known now. */
      const planAgain = () => {
        const now = store.get();
        if (now?.id === batch.id)
          plan = planPlaces(
            planItemsOf(now, view.units, view.unplaced),
            placesLeft(view.units, now.lost, readHere ? null : readAt),
          );
      };
      /** Reads the places again, best effort: false when they could not be read. */
      const readPlaces = async (): Promise<boolean> => {
        try {
          const read = placesOf(await api.get<RackView>("/racks", requestFor(batch)));
          ensure(batch);
          view = read;
          readHere = true;
          return true;
        } catch (error) {
          if (error instanceof BatchGoneError || error instanceof PersonChangedError) throw error;
          return false;
        }
      };
      /**
       * The place an add was sent to, or its spot, is gone: remembered, and the rest planned over the places read
       * again. The photos meant for it are not sent there one after another: they wait (`asShown`) until the person saw
       * where they go now, or chose another place.
       */
      const lose = async (what: "place" | "spot", at: SentAdd) => {
        const read = await readPlaces();
        const after = view.units.find((u) => u.id === at.locationId);
        const lost: LostPlace | null =
          !at.locationId || (what === "spot" && read && after && at.slot && hasSpot(after, at.slot))
            ? null // it is there after all: made larger again meanwhile
            : what === "place" || (read && !after)
              ? { locationId: at.locationId, slot: null }
              : at.slot
                ? { locationId: at.locationId, slot: at.slot, readAt }
                : null;
        // smaller, and how much is not known: nothing more goes there in this run
        if (!read) view = { ...view, units: view.units.filter((u) => u.id !== at.locationId) };
        if (lost) remember(batch, lost);
        planAgain();
      };
      /** What the server keeps for a photo's key: what it added, null when it added nothing. */
      const addedBefore = async (key: string): Promise<AddBottlesResult | null> => {
        const known = (await lookupAdds(api, [key], requestFor(batch))).find((a) => a.key === key);
        ensure(batch);
        if (known && !known.result) throw addedAndGone();
        return known?.result ?? null;
      };
      // The photos the button counted (`sendableOf`), fixed at the press: one that becomes ready during the run waits
      // for the next press, and nothing of a photo can be changed while the run is on (every change is refused).
      const pressed = new Set(sendableOf(batch, plan).map((i) => i.key));
      patchBatch(batch, { saving: true });
      const generation = api.generation();
      let saved = 0;
      try {
        // exact spots first (scan/batch-places.ts), a photo perhaps added on its spot among them, so that no other
        // bottle takes that spot first; then photo order. A photo's wine is created once, also for those following it.
        for (const { key } of sendOrder(planItems)) {
          const current = store.get();
          if (current?.id !== batch.id) break;
          const item = current.items.find((i) => i.key === key);
          if (!pressed.has(key) || !item || !ready(current, item)) continue;
          // a save that may have gone through is sent again exactly as it was
          const frozen = item.mayHaveSaved ? item.sent : null;
          const planned = plan.get(key);
          const where = planned ? savePlaceOf(planned) : { locationId: null, slot: null };
          // a spot that clashes, or a place that is gone: this photo waits until another is chosen
          if (!frozen && where === "hold") continue;
          // nor does it go to a place the person has not seen it planned for: the screen shows it, the next press sends
          if (!frozen && !asShown(shown.get(key), planned)) continue;
          const { choice, year, wineId: known } = effective(current, item);
          const into = target(current, item);
          patch(batch, key, {
            saving: true,
            saveAttempts: item.saveAttempts + 1,
            saveError: null,
            sent: frozen, // what an earlier, refused try sent is not on its way now
          });
          let sent = false;
          /** Certain, although it was refused or its first answer was lost: this photo's key added nothing. */
          let nothingAdded = false;
          /** Its key added nothing so far, but an earlier try may still be on its way: it stays as it is. */
          let tooSoon = false;
          let answered = false;
          try {
            let body: SentAdd;
            if (frozen) body = frozen;
            else {
              let wineId = known;
              if (wineId === null && choice!.kind === "new") {
                const created = await createWine(api, choice!.wine, requestFor(batch));
                ensure(batch);
                wineId = created.id;
                // the photo whose wine this is holds it from now on, as a wine that exists (never renamed into a
                // second one); the photo this one follows uses it rather than creating it again
                const owner = into ?? item;
                patch(batch, owner.key, {
                  choice: { kind: "existing", wine: created },
                  editingNew: false,
                  createdWine: created,
                });
              }
              // never reached: a photo that is ready has a wine chosen (savable)
              if (wineId === null) throw new Error("No wine was chosen.");
              ensure(batch);
              const place = where as Exclude<typeof where, "hold">;
              body = {
                wineId,
                year,
                quantity: item.quantity,
                priceCents: item.priceCents,
                purchasedAt: item.purchasedAt,
                locationId: place.locationId,
                slot: place.locationId ? place.slot : null,
              };
            }
            patch(batch, key, { sent: body });
            // on the device before it goes; a device that cannot does not hold it up: its key adds once
            await kept?.written();
            ensure(batch);
            sent = true;
            const result = await addBottles(
              api,
              {
                ...body,
                imageId: photoIdOf(item.result),
                idempotencyKey: item.key,
              },
              requestFor(batch),
            ).catch(async (error: unknown) => {
              const gone = placeGone(error);
              if (!gone) throw error;
              answered = true;
              await lose(gone, body);
              if (item.mayHaveSaved) {
                // Unlike "taken", this is also said of a key that did add its bottles (its place was emptied and
                // deleted since): the server looks the key up first, but checks the place before it answers the
                // repeat. So it is asked.
                const before = await addedBefore(key);
                if (before) return before;
                // the try whose answer was lost may still be running there, and add its bottles after all
                tooSoon = running() - (item.addLostAt ?? running()) < ADDING_AT_MOST_MS;
              }
              nothingAdded = !tooSoon;
              throw error;
            });
            ensure(batch);
            patch(batch, key, {
              saving: false,
              saved: result,
              mayHaveSaved: false,
              unclear: false,
            });
            // The server put this photo's other bottles on its own next free spots, which may be spots planned for a
            // photo still to send: the rest are planned again over the places as they are now (best effort).
            if (body.locationId) {
              if (await readPlaces()) planAgain();
            }
            saved += 1;
          } catch (error) {
            if (error instanceof BatchGoneError) break;
            if (error instanceof PersonChangedError) {
              await dropBatch(batch);
              break;
            }
            // By itself, only "that spot was just taken" is certain to come after the server looked the key up and
            // found it unused (it answers a known key with what it added, before any spot is worked out): nothing was
            // added, so a photo perhaps added is no longer frozen, its place is planned anew and it can be left out.
            // The same goes for a place that is gone, once the server was asked about the key (`addedBefore`). Every
            // other refusal (a session, a household, a limit, a body refused before that look-up) leaves a photo that
            // may already be in the cellar as it was: frozen, tried again with the same key. A photo never sent
            // before, refused, added nothing: its key was never kept.
            const taken = sent && spotTaken(error);
            const free = taken || nothingAdded;
            patch(batch, key, {
              saving: false,
              saveError: error,
              // perhaps added, and refused in a way no retry changes: said so, and no longer counted as ready
              unclear: Boolean(frozen) && !free && !tooSoon && refusedForGood(error),
              mayHaveSaved: free ? false : item.mayHaveSaved || (sent && saveMayHaveReached(error)),
              ...(free && frozen ? { sent: null } : {}),
              ...(sent && !answered && saveMayHaveReached(error) ? { addLostAt: running() } : {}),
              // that spot is somebody else's now: the next free spot of the same place is proposed instead
              ...(taken && item.place.kind === "spot"
                ? {
                    place: {
                      kind: "unit",
                      locationId: item.place.locationId,
                      label: item.place.label,
                    } as PlaceChoice,
                  }
                : {}),
            });
          }
        }
      } finally {
        patchBatch(batch, { saving: false });
        void goOnAfterAbsence();
        if (saved > 0 && api.generation() === generation) deps.changed?.(batch.userId);
      }
    },

    async end() {
      const batch = store.get();
      if (!batch) return true;
      if (batch.saving || batch.preparing > 0) return false;
      epoch += 1;
      store.set(null);
      for (const item of batch.items) await files.forget(urisOf(item));
      await kept?.written(); // off the device too, before a slow connection is asked anything
      if (batch.sessionId && batch.items.length > 0) {
        try {
          await completeScanSession(api, batch.sessionId, sessionSummaryOf(batch), meantFor(batch));
        } catch {
          // best effort: a batch that is not closed expires by itself; nothing of the person's depends on it
        }
      }
      return true;
    },

    async kept() {
      if (!kept || store.get()?.items.length) return { status: "none" };
      return kept.look();
    },

    told: async () => kept?.told(),

    async unfinished(householdId) {
      const userId = deps.currentUser();
      if (!userId) return null;
      const batch = store.get();
      const here =
        batch?.userId === userId && batch.householdId === householdId && batch.items.length > 0
          ? { id: batch.id, startedAt: kept?.startedAt(batch.id) ?? null, ...leftOf(batch.items) }
          : null;
      const inMemory = here && here.photos > 0 ? here : null;
      // also beside one in memory that is not kept: of another household, for one
      const onDevice = (await kept?.left(householdId)) ?? null;
      if ((!inMemory && !onDevice) || deps.currentUser() !== userId) return null;
      return {
        userId,
        householdId,
        photos: (inMemory?.photos ?? 0) + (onDevice?.photos ?? 0),
        bottles: (inMemory?.bottles ?? 0) + (onDevice?.bottles ?? 0),
        inMemory: inMemory?.id ?? null,
        onDevice: onDevice?.startedAt ?? inMemory?.startedAt ?? null,
      };
    },

    async abandon({ userId, householdId, inMemory, onDevice }) {
      if (deps.currentUser() !== userId) return;
      const batch = store.get();
      // opened since, it is still that one
      const same =
        batch?.id === inMemory ||
        (batch !== null && onDevice !== null && kept?.startedAt(batch.id) === onDevice);
      if (batch && same) {
        epoch += 1;
        store.set(null);
        for (const item of batch.items) await files.forget(urisOf(item));
        await kept?.written(); // off the device too
      }
      if (onDevice !== null) await kept?.abandon(householdId, onDevice);
    },

    // one at a time: a second tap gets what the first one gets
    open: () => (opening ??= openKept().finally(() => (opening = null))),

    discardKept: async () => kept?.discard(),

    async scopeChanged(userId, householdId) {
      const batch = store.get();
      if (!batch) {
        await kept?.tidy();
        return false;
      }
      const otherPerson = batch.userId !== userId;
      const otherHousehold =
        householdId !== undefined &&
        deps.currentHousehold !== undefined &&
        batch.householdId !== householdId;
      if (!otherPerson && !otherHousehold) return false;
      await dropBatch(batch);
      await kept?.written(); // off the device too
      await kept?.tidy();
      return true;
    },
  };
}
