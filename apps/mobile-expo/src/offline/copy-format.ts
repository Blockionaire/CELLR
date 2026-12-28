import {
  averagePrice,
  splitByCurrency,
  type CellarView,
  type Me,
  type RackView,
  type VintageDetail,
  type VintageInsightView,
} from "@cellr/domain";
import type { ExtrasView } from "../api/extras";
import { cellarKey, meKey, racksKey, wineExtrasKey, wineInsightKey, wineKey } from "../api/keys";

/**
 * WHAT THE SAVED COPY OF A CELLAR IS (docs/mobile/SAVED-CELLAR.md): one person's view of one household, as the API
 * answered it, with when each part was fetched. Plain data and its rules; where it lies is vault.ts, when it is
 * written, shown and thrown away is saved-copy.ts.
 *
 * Not in it, on purpose: tokens, the e-mail address, the photo, the choices about the AI (a copy must never count as
 * consent), other households, and a wine's sources and community ratings (those can be withdrawn at any moment, and are
 * never shown from memory: the domain's SOURCES_FRESHNESS).
 */

/**
 * Goes up with every change of what is stored that an older app wrote differently, also when only the API's own shapes
 * change (@cellr/domain): a copy with another number is thrown away, never converted.
 */
export const COPY_FORMAT = 1;

const DAY_MS = 86_400_000;
/** Older than this it is not shown any more: a cellar changes. */
export const COPY_MAX_AGE_MS = 30 * DAY_MS;
/** The whole copy, as text. The pages fetched longest ago go first. */
export const COPY_MAX_BYTES = 8 * 1024 * 1024;
/** How many wines keep their page. */
export const COPY_MAX_WINES = 300;

/** An answer of the API and when it came (ms). */
export interface Saved<T> {
  at: number;
  data: T;
}

export interface SavedWine {
  page: Saved<VintageDetail>;
  insight?: Saved<VintageInsightView>;
  extras?: Saved<ExtrasView>;
}

export interface SavedCopy {
  format: typeof COPY_FORMAT;
  userId: string;
  householdId: string;
  /** `GET /me`, without what a copy must not hold (`meForCopy`). */
  me: Saved<Me>;
  cellar: Saved<CellarView>;
  racks: Saved<RackView>;
  /** The page fetched last first. */
  wines: SavedWine[];
}

/** From when the copy is: its older half. */
export const copyFrom = (copy: Pick<SavedCopy, "cellar" | "racks">): number =>
  Math.min(copy.cellar.at, copy.racks.at);

/** Only what the cellar's screens need of a person, and of their households only this one. Null: not theirs. */
export function meForCopy(me: Me, householdId: string): Me | null {
  const household = me.households.find((h) => h.id === householdId);
  if (!household || me.activeHouseholdId !== householdId) return null;
  const { id, name, currency, role, memberCount } = household;
  return {
    userId: me.userId,
    email: null,
    displayName: me.displayName,
    avatarUrl: null,
    locale: me.locale,
    activeHouseholdId: householdId,
    households: [{ id, name, currency, role, memberCount }],
  };
}

/**
 * A wine's page held against the places as they were fetched later: a bottle that moved is shown where it is now, one
 * that left is not shown. Null when the places know a bottle this page does not (added since): then the page is not
 * right any more, and what the list knows is shown instead (features/cellar/wine-basics.tsx).
 */
export function withPlaces(
  page: Saved<VintageDetail>,
  racks: Saved<RackView>,
): VintageDetail | null {
  const detail = page.data;
  if (racks.at <= page.at) return detail;
  const spots = new Map<
    string,
    { id: string | null; label: string | null; row: number | null; col: number | null }
  >();
  for (const unit of racks.data.units)
    for (const b of unit.bottles)
      if (b.vintageId === detail.vintageId)
        spots.set(b.bottleId, { id: unit.id, label: unit.label, row: b.row, col: b.col });
  for (const b of racks.data.unplaced)
    if (b.vintageId === detail.vintageId)
      spots.set(b.bottleId, { id: null, label: null, row: null, col: null });
  const known = new Set(detail.bottles.map((b) => b.id));
  for (const id of spots.keys()) if (!known.has(id)) return null;
  let changed = false;
  const bottles = detail.bottles.flatMap((bottle) => {
    const spot = spots.get(bottle.id);
    if (!spot) {
      changed = true;
      return [];
    }
    const same =
      spot.id === bottle.locationId &&
      spot.label === bottle.locationLabel &&
      spot.row === bottle.row &&
      spot.col === bottle.col;
    if (same) return [bottle];
    changed = true;
    return [
      { ...bottle, locationId: spot.id, locationLabel: spot.label, row: spot.row, col: spot.col },
    ];
  });
  if (!changed) return detail;
  return { ...detail, bottles, ...pricesLeft(detail, bottles) };
}

/** The mean price again, as the server counts it (server/cellar/service.ts, `pricesOf`), over the bottles still there. */
function pricesLeft(
  detail: VintageDetail,
  bottles: VintageDetail["bottles"],
): Partial<VintageDetail> {
  if (detail.currency === null || bottles.length === detail.bottles.length) return {};
  const known = bottles.filter((b) => b.priceCents !== null);
  const { counted, uncounted } = splitByCurrency(known, detail.currency, (b) => b.currency);
  return {
    averagePriceCents: averagePrice(counted),
    currency: known.length > 0 ? detail.currency : null,
    uncounted,
  };
}

/** What a copy is made of: the answers the app has now. */
export interface CopyParts {
  me: Saved<Me>;
  householdId: string;
  cellar: Saved<CellarView>;
  racks: Saved<RackView>;
  /** By vintage id. */
  wines: ReadonlyMap<string, SavedWine>;
}

/**
 * The copy to write: only wines still in the list, no page older than the age limit, each held against the places, the
 * newest `COPY_MAX_WINES`. Null when it would not be this person's in this household.
 */
export function buildCopy(parts: CopyParts, now: number): SavedCopy | null {
  const me = meForCopy(parts.me.data, parts.householdId);
  if (!me) return null;
  const listed = new Set(parts.cellar.data.items.map((item) => item.vintageId));
  const wines = [...parts.wines.values()]
    .filter((w) => listed.has(w.page.data.vintageId) && now - w.page.at <= COPY_MAX_AGE_MS)
    .sort((a, b) => b.page.at - a.page.at)
    .flatMap((wine) => {
      const data = withPlaces(wine.page, parts.racks);
      return data
        ? [data === wine.page.data ? wine : { ...wine, page: { at: wine.page.at, data } }]
        : [];
    })
    .slice(0, COPY_MAX_WINES);
  return {
    format: COPY_FORMAT,
    userId: me.userId,
    householdId: parts.householdId,
    me: { at: parts.me.at, data: me },
    cellar: parts.cellar,
    racks: parts.racks,
    wines,
  };
}

/** How many bytes a text takes as UTF-8, without making them. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) bytes += 1;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit < 0xdc00) {
      bytes += 4; // the first half of a pair: the two together take four
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * The copy as text, at most `maxBytes`: wine pages are left out, the oldest first, until it fits. Null when the list
 * and the places alone are too much: then there is no copy, rather than half a cellar that looks whole.
 */
export function serializeCopy(copy: SavedCopy, maxBytes = COPY_MAX_BYTES): string | null {
  const head = JSON.stringify({ ...copy, wines: [] });
  let size = utf8Length(head);
  if (size > maxBytes) return null;
  const pages: string[] = [];
  for (const wine of copy.wines) {
    const page = JSON.stringify(wine);
    size += utf8Length(page) + 1;
    if (size > maxBytes) break;
    pages.push(page);
  }
  // `wines` is the last field of the head, and empty
  return `${head.slice(0, -"[]}".length)}[${pages.join(",")}]}`;
}

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const allOf = (value: unknown, check: (entry: Loose) => boolean): boolean =>
  Array.isArray(value) && value.every((entry) => isObject(entry) && check(entry));
const orNull = (value: unknown, check: (value: unknown) => boolean) =>
  value === null || check(value);

const isSaved = (value: unknown, check: (data: Loose) => boolean): boolean =>
  isObject(value) && isNumber(value.at) && isObject(value.data) && check(value.data);

const isPlaced = (b: Loose) =>
  isText(b.bottleId) &&
  isText(b.vintageId) &&
  typeof b.wineName === "string" &&
  orNull(b.row, isNumber) &&
  orNull(b.col, isNumber);

const isBottle = (b: Loose) =>
  isText(b.id) && isText(b.status) && orNull(b.locationId, isText) && orNull(b.row, isNumber);

const isPage = (d: Loose) =>
  isText(d.vintageId) &&
  isObject(d.wine) &&
  isText(d.wine.id) &&
  typeof d.wine.name === "string" &&
  isObject(d.drink) &&
  orNull(d.year, isNumber) &&
  allOf(d.bottles, isBottle) &&
  allOf(d.opened, isBottle) &&
  allOf(d.tastings, (t) => isText(t.id));

const isWine = (w: Loose) =>
  isSaved(w.page, isPage) &&
  (w.insight === undefined || isSaved(w.insight, (d) => typeof d.ready === "boolean")) &&
  (w.extras === undefined || isSaved(w.extras, (d) => allOf(d.items, (e) => isText(e.bottleId))));

const hasShape = (c: Loose): boolean =>
  isText(c.userId) &&
  isText(c.householdId) &&
  isSaved(
    c.me,
    (me) =>
      me.userId === c.userId &&
      me.activeHouseholdId === c.householdId &&
      allOf(me.households, (h) => h.id === c.householdId && typeof h.name === "string"),
  ) &&
  isSaved(
    c.cellar,
    (view) =>
      isNumber(view.bottleCount) &&
      allOf(
        view.items,
        (item) =>
          isText(item.vintageId) &&
          isText(item.wineId) &&
          typeof item.wineName === "string" &&
          isNumber(item.count) &&
          Array.isArray(item.places) &&
          isObject(item.drink),
      ),
  ) &&
  isSaved(
    c.racks,
    (view) =>
      allOf(
        view.units,
        (unit) =>
          isText(unit.id) &&
          typeof unit.label === "string" &&
          isNumber(unit.rows) &&
          isNumber(unit.cols) &&
          allOf(unit.bottles, isPlaced),
      ) && allOf(view.unplaced, isPlaced),
  ) &&
  allOf(c.wines, isWine);

/**
 * A copy's text read back for this person, or null: damaged, another format, someone else's, too old, or from the
 * future (more than a day: then its age means nothing). Whoever gets null throws the copy away.
 */
export function parseCopy(text: string, userId: string, now: number): SavedCopy | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value) || value.format !== COPY_FORMAT || value.userId !== userId) return null;
  if (!hasShape(value)) return null;
  const copy = value as unknown as SavedCopy;
  const age = now - copyFrom(copy);
  if (age > COPY_MAX_AGE_MS || age < -DAY_MS) return null;
  return { ...copy, wines: copy.wines.filter((w) => now - w.page.at <= COPY_MAX_AGE_MS) };
}

/** One answer of the copy, under the key its screen asks for (api/keys.ts). */
export interface CopyEntry {
  key: readonly unknown[];
  at: number;
  data: unknown;
}

/** Every answer the copy holds, for the cache of API answers. */
export function copyEntries(copy: SavedCopy): CopyEntry[] {
  const { userId, householdId } = copy;
  const entries: CopyEntry[] = [
    { key: meKey(userId), ...copy.me },
    { key: cellarKey(userId, householdId), ...copy.cellar },
    { key: racksKey(userId, householdId), ...copy.racks },
  ];
  for (const { page, insight, extras } of copy.wines) {
    const id = page.data.vintageId;
    entries.push({ key: wineKey(userId, householdId, id), ...page });
    if (insight) entries.push({ key: wineInsightKey(userId, householdId, id), ...insight });
    if (extras) entries.push({ key: wineExtrasKey(userId, householdId, id), ...extras });
  }
  return entries;
}
