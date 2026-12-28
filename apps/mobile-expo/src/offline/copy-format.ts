import {
  averagePrice,
  samePageKey,
  sourceMarks,
  splitByCurrency,
  type CellarItem,
  type CellarView,
  type ImageRef,
  type Me,
  type RackView,
  type ValuationSource,
  type VintageDetail,
  type VintageInsightView,
} from "@cellr/domain";
import type { ExtrasView } from "../api/extras";
import { cellarKey, meKey, racksKey, wineExtrasKey, wineInsightKey, wineKey } from "../api/keys";

/**
 * WHAT THE SAVED COPY OF A CELLAR IS (docs/mobile/SAVED-CELLAR.md): one person's view of one household, as the API
 * answered it, with when each part was fetched. Two things: the list with the places (`SavedList`), and the wines'
 * pages (`SavedWine`), which are many and are read one by one (pages.ts). Plain data and its rules; where it lies is
 * vault.ts, when it is written, shown and thrown away is saved-copy.ts, how it is filled is filler.ts.
 *
 * In it, because the household sees it anyway: what its members wrote about a wine, with their first names, and who gave
 * a bottle. What someone takes back must not live on here, so a wine's page goes as soon as a newer list shows that
 * the wine changed (`changedWines`), and after a week on a phone that has been online since (`unconfirmed`).
 *
 * Not in it, on purpose: tokens, the e-mail address, the photo, the choices about the AI (a copy must never count as
 * consent), other households, who wrote something or added a photo by their user id, the web pages a profile or a price was read from, and
 * a wine's sources and community ratings (those can be withdrawn at any moment, and are never shown from memory: the
 * domain's SOURCES_FRESHNESS).
 */

/**
 * Goes up with every change of what is stored that an older app wrote differently, also when only the API's own shapes
 * change (@cellr/domain): a copy with another number is thrown away, never converted.
 */
export const COPY_FORMAT = 2;

const DAY_MS = 86_400_000;
/** Older than this it is not shown any more: a cellar changes. By the phone's own clock, the only one there is offline. */
export const COPY_MAX_AGE_MS = 30 * DAY_MS;
/** A wine's page not fetched again for this long goes, once the phone had the time to fetch it since (`unconfirmed`). */
export const COPY_PAGE_UNCONFIRMED_MS = 7 * DAY_MS;
/** That time: this long with a connection, all together. And however short the connections were, a page this old goes. */
export const CATCH_UP_MS = 10 * 60_000;
export const COPY_PAGE_AT_MOST_MS = 14 * DAY_MS;
/** Everything together: the list, the places and the pages. The pages fetched longest ago go first. */
export const COPY_MAX_BYTES = 16 * 1024 * 1024;
/** The list and the places alone, which are written and read whole. */
export const LIST_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Whether a page last fetched at `at` may no longer be kept. `connected`: how long the phone had a connection since a
 * moment. Someone who comes back after ten days gets the time to fetch it again first: thrown away at the first sign of a
 * connection, the cellar would be empty when that connection is gone again a moment later.
 */
export const unconfirmed = (
  at: number,
  now: number,
  connected: (since: number) => number,
): boolean =>
  now - at > COPY_PAGE_AT_MOST_MS ||
  (now - at > COPY_PAGE_UNCONFIRMED_MS && connected(at + COPY_PAGE_UNCONFIRMED_MS) > CATCH_UP_MS);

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

/** The list and the places, and whose they are. */
export interface SavedList {
  format: typeof COPY_FORMAT;
  userId: string;
  householdId: string;
  /** `GET /me`, without what a copy must not hold (`meForCopy`). */
  me: Saved<Me>;
  cellar: Saved<CellarView>;
  racks: Saved<RackView>;
}

/** From when the copy is: its older half. */
export const copyFrom = (copy: Pick<SavedList, "cellar" | "racks">): number =>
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

/** Without who added the photo: like `TastingView.userId` that only serves a report, which needs a connection. */
const slimImage = (image: ImageRef | null): ImageRef | null =>
  image?.addedBy ? { ...image, addedBy: null } : image;
const slimImages = <T extends { image: ImageRef | null }>(entries: T[]): T[] =>
  entries.some((e) => e.image?.addedBy)
    ? entries.map((e) => (e.image?.addedBy ? { ...e, image: slimImage(e.image) } : e))
    : entries;

const slimCellar = (view: CellarView): CellarView => {
  const items = slimImages(view.items);
  return items === view.items ? view : { ...view, items };
};

function slimRacks(view: RackView): RackView {
  let same = true;
  const of = (bottles: RackView["unplaced"]) => {
    const slimmer = slimImages(bottles);
    if (slimmer !== bottles) same = false;
    return slimmer;
  };
  const units = view.units.map((unit) => ({ ...unit, bottles: of(unit.bottles) }));
  const unplaced = of(view.unplaced);
  return same ? view : { ...view, units, unplaced };
}

const slimPage = (page: VintageDetail): VintageDetail =>
  page.tastings.some((t) => t.userId !== "") || page.image?.addedBy || page.backImage?.addedBy
    ? {
        ...page,
        image: slimImage(page.image),
        backImage: slimImage(page.backImage),
        tastings: page.tastings.map((t) => ({ ...t, userId: "" })),
      }
    : page;

/** Stands for a web page that is left out ("" for one without an address). Its number tells the sites apart: from how many a price is, is said. */
const LEFT_OUT = /^(https:\/\/site-\d+\.invalid\/)?$/;
/** The pages that can be opened: not those a saved copy left out. */
export const linksOf = <T extends { url: string }>(sources: readonly T[]): T[] =>
  sources.filter((source) => !LEFT_OUT.test(source.url));

/** What a price says about itself (no bottle size, an auction) stays; the name and the address of its page do not. */
function slimSources(sources: ValuationSource[]): ValuationSource[] {
  const sites: string[] = [];
  return sources.map((source) => {
    const site = samePageKey(source.url)?.split("/")[0] ?? "";
    if (!sites.includes(site)) sites.push(site);
    const url = site && `https://site-${sites.indexOf(site) + 1}.invalid/`;
    return { name: "", url, ...sourceMarks(source) };
  });
}

/**
 * The stored profile and value, and what other years cost when no price was found, without the pages they were read from: opening one needs a connection. Nor what the AI
 * wrote about what a value rests on (`basis`): free text, which can name a shop.
 */
function slimInsight(view: VintageInsightView): VintageInsightView {
  const { insight, valuation, priceMiss } = view;
  const other = priceMiss?.otherVintages;
  const value = insight?.output.value;
  const links =
    insight?.output.sources.length ||
    linksOf([...(valuation?.sources ?? []), ...(other?.sources ?? [])]).length;
  if (!links && !value?.basis && !valuation?.basis) return view;
  return {
    ...view,
    insight: insight && {
      ...insight,
      output: { ...insight.output, sources: [], ...(value && { value: { ...value, basis: "" } }) },
    },
    valuation: valuation && {
      ...valuation,
      basis: "",
      sources: slimSources(valuation.sources),
    },
    ...(other && {
      priceMiss: {
        ...priceMiss,
        otherVintages: { ...other, sources: slimSources(other.sources) },
      },
    }),
  };
}

/** By answer: made once, so that the same answer is the same object again and is not written again. */
const slimmed = new WeakMap<object, object>();
const slim = <T extends object>(saved: Saved<T>, of: (data: T) => T): Saved<T> => {
  const data = (slimmed.get(saved.data) as T | undefined) ?? of(saved.data);
  slimmed.set(saved.data, data);
  return data === saved.data ? saved : { at: saved.at, data };
};

type Spots = Map<
  string,
  { id: string | null; label: string | null; row: number | null; col: number | null }
>;

/** Where every bottle is, by wine and then by bottle: made once for all pages. */
export function spotsOf(racks: RackView): ReadonlyMap<string, Spots> {
  const wines = new Map<string, Spots>();
  const put = (
    vintageId: string,
    bottleId: string,
    spot: NonNullable<ReturnType<Spots["get"]>>,
  ) => {
    const spots = wines.get(vintageId) ?? new Map();
    wines.set(vintageId, spots.set(bottleId, spot));
  };
  for (const unit of racks.units)
    for (const b of unit.bottles)
      put(b.vintageId, b.bottleId, { id: unit.id, label: unit.label, row: b.row, col: b.col });
  for (const b of racks.unplaced)
    put(b.vintageId, b.bottleId, { id: null, label: null, row: null, col: null });
  return wines;
}

/**
 * A wine's page held against the places as they were fetched later: a bottle that moved is shown where it is now, one
 * that left is not shown. Null when the places know a bottle this page does not (added since): then the page is not
 * right any more, and what the list knows is shown instead (features/cellar/wine-basics.tsx).
 */
export function withPlaces(
  page: Saved<VintageDetail>,
  racks: Saved<RackView>,
  where: ReadonlyMap<string, Spots> = spotsOf(racks.data),
): VintageDetail | null {
  const detail = page.data;
  if (racks.at <= page.at) return detail;
  const spots: Spots = where.get(detail.vintageId) ?? new Map();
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

/**
 * Which bottles these are, in a few characters: to see without reading a wine's page whether the places know other
 * bottles of it than the page does (FNV-1a over the sorted ids).
 */
export function bottlesMark(ids: Iterable<string>): string {
  let hash = 0x811c9dc5;
  for (const id of [...ids].sort())
    for (let i = 0; i <= id.length; i += 1)
      hash = Math.imul(hash ^ (i < id.length ? id.charCodeAt(i) : 0x2c), 0x01000193);
  return (hash >>> 0).toString(36);
}
/** That of every wine, as the places know it; a wine without bottles is not in it. */
export const marksOf = (racks: RackView): ReadonlyMap<string, string> =>
  new Map([...spotsOf(racks)].map(([id, spots]) => [id, bottlesMark(spots.keys())]));
/** That of a wine the places know no bottle of. */
export const NO_BOTTLES = bottlesMark([]);

/** What the list of a copy is made of: the answers the app has now. */
export interface ListParts {
  me: Saved<Me>;
  householdId: string;
  cellar: Saved<CellarView>;
  racks: Saved<RackView>;
}

/** Gives the screen its turn (a tap, a frame) between two pieces of work. */
export type Pause = () => Promise<void>;
export const nextTurn: Pause = () => new Promise((resolve) => setTimeout(resolve, 0));
/** A large cellar is compared and written in pieces: no longer than this at a stretch, plus one piece. */
const STRETCH_MS = 8;
export function stretches(pause: Pause) {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < STRETCH_MS) return;
    await pause();
    since = performance.now();
  };
}

/**
 * What the household itself says about a wine in the list: what it wrote, scored, photographed, keeps for an occasion, and
 * how it named the wine or set its window. Not what changes by itself, or a new month would empty the copy: an estimated
 * window's phase and position, a looked-up value, and where the bottles are (`withPlaces`). A field left out here lives
 * at most `COPY_PAGE_AT_MOST_MS`.
 */
const householdSays = (item: CellarItem): string =>
  JSON.stringify([
    [item.producer, item.wineName, item.type, item.year],
    [item.region, item.appellation ?? null, item.countryCode],
    item.image?.id ?? null,
    item.rating,
    item.reserved ?? null,
    item.notes ?? [],
    item.drink.source === "own" ? [item.drink.from, item.drink.until] : null,
  ]);

/**
 * The household's own value of one bottle, as far as the list tells (`worth.own`): 0 when it gave none, null when it did
 * and it fits none of these bottles. Undefined when the list says nothing of worth at all (it could not be read).
 */
const ownValue = ({ worth }: CellarItem): number | null | undefined =>
  worth && (worth.own ? (worth.cents === null ? null : worth.cents / worth.counted) : 0);
function saysElse(a: CellarItem, b: CellarItem): boolean {
  if (householdSays(a) !== householdSays(b)) return true;
  const [before, after] = [ownValue(a), ownValue(b)];
  return before !== undefined && after !== undefined && before !== after;
}

/** What the list says one bottle is worth; undefined when it says nothing of worth. */
const price = ({ worth }: CellarItem): number | null | undefined =>
  worth && (worth.cents === null ? null : worth.cents / worth.counted);
/**
 * The wines of which a newer list has another price than an older one: looked up since, here or by someone else. Their
 * pages stay, since nobody took anything back, but are fetched again soon (filler.ts).
 */
export function pricedAnew(before: CellarView, after: CellarView): string[] {
  const was = new Map(before.items.map((item) => [item.vintageId, item]));
  return after.items.flatMap((item) => {
    const last = was.get(item.vintageId);
    if (!last || last === item) return [];
    const [then, now] = [price(last), price(item)];
    return then !== undefined && now !== undefined && then !== now ? [item.vintageId] : [];
  });
}

/** The wines about which the household says something else in a newer list than in an older one, or that are gone. */
export async function changedWines(
  before: CellarView,
  after: CellarView,
  pause: Pause = nextTurn,
): Promise<Set<string>> {
  const now = new Map(after.items.map((item) => [item.vintageId, item]));
  const changed = new Set<string>();
  const breathe = stretches(pause);
  for (const item of before.items) {
    const next = now.get(item.vintageId);
    // an answer that did not change keeps its objects (query-core)
    if (next !== item && (!next || saysElse(item, next))) changed.add(item.vintageId);
    await breathe();
  }
  return changed;
}

/** The list to write. Null when it would not be this person's in this household. */
export function buildList(parts: ListParts): SavedList | null {
  const me = meForCopy(parts.me.data, parts.householdId);
  if (!me) return null;
  return {
    format: COPY_FORMAT,
    userId: me.userId,
    householdId: parts.householdId,
    me: { at: parts.me.at, data: me },
    cellar: slim(parts.cellar, slimCellar),
    racks: slim(parts.racks, slimRacks),
  };
}

/** A wine's page as it is kept: without what a copy must not hold. */
export const slimWine = ({ page, insight, extras }: SavedWine): SavedWine => ({
  page: slim(page, slimPage),
  ...(insight && { insight: slim(insight, slimInsight) }),
  ...(extras && { extras }),
});

/** About how much the list and the places hold, at no cost: whether one that was too large is worth another try. */
export function bulkOf({ cellar, racks }: Pick<SavedList, "cellar" | "racks">): string {
  const { items } = cellar.data;
  const written = items.reduce(
    (sum, i) => sum + (i.notes ?? []).reduce((n, t) => n + t.length, 0),
    0,
  );
  const placed = racks.data.units.reduce((sum, unit) => sum + unit.bottles.length, 0);
  return [items.length, written, placed, racks.data.unplaced.length].join();
}

/** Arrays longer than this are written in pieces of so many entries. */
const PIECE = 50;

/** `JSON.stringify(value)`, in pieces that are each quick to make, also for a list of thousands. */
function* jsonPieces(value: unknown, depth = 5): Generator<string> {
  if (depth === 0 || typeof value !== "object" || value === null) {
    yield JSON.stringify(value) ?? "null";
  } else if (Array.isArray(value)) {
    yield "[";
    if (value.length > PIECE)
      for (let i = 0; i < value.length; i += PIECE)
        yield (i ? "," : "") + JSON.stringify(value.slice(i, i + PIECE)).slice(1, -1);
    else
      for (const [i, entry] of value.entries()) {
        if (i) yield ",";
        yield* jsonPieces(entry, depth - 1);
      }
    yield "]";
  } else {
    yield "{";
    let first = true;
    for (const [name, entry] of Object.entries(value)) {
      if (entry === undefined) continue;
      yield `${first ? "" : ","}${JSON.stringify(name)}:`;
      yield* jsonPieces(entry, depth - 1);
      first = false;
    }
    yield "}";
  }
}

/** Pieces of bytes put together. */
export function joined(parts: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

/**
 * The list as JSON in UTF-8. Null when it is more than `maxBytes`: then there is no copy, rather than half a cellar that
 * looks whole. Made in pieces with a `pause` between them, so that saving a cellar of thousands never holds up a tap.
 */
export async function serializeList(
  list: SavedList,
  maxBytes = LIST_MAX_BYTES,
  pause: Pause = nextTurn,
): Promise<Uint8Array | null> {
  const encoder = new TextEncoder();
  const breathe = stretches(pause);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const piece of jsonPieces(list)) {
    const part = encoder.encode(piece);
    size += part.length;
    if (size > maxBytes) return null;
    parts.push(part);
    await breathe();
  }
  return joined(parts);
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
  );

function parsed(text: string): Loose | null {
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * A list's text read back for this person, or null: damaged, another format, someone else's, too old, or from the
 * future (more than a day: then its age means nothing). Whoever gets null throws the copy away.
 */
export function parseList(text: string, userId: string, now: number): SavedList | null {
  const value = parsed(text);
  if (value?.format !== COPY_FORMAT || value.userId !== userId || !hasShape(value)) return null;
  const list = value as unknown as SavedList;
  // who this is counts as well: without it there is no copy to show, and it holds their name and the household's
  const age = now - Math.min(copyFrom(list), list.me.at);
  return age > COPY_MAX_AGE_MS || age < -DAY_MS ? null : list;
}

/** A wine's page read back, or null when it is not one. */
export function parseWine(text: string): SavedWine | null {
  const value = parsed(text);
  return value && isWine(value) ? (value as unknown as SavedWine) : null;
}

/** One answer of the copy, under the key its screen asks for (api/keys.ts). */
export interface CopyEntry {
  key: readonly unknown[];
  at: number;
  data: unknown;
}

/** The answers of the list, for the cache of API answers. */
export const listEntries = (list: SavedList): CopyEntry[] => [
  { key: meKey(list.userId), ...list.me },
  { key: cellarKey(list.userId, list.householdId), ...list.cellar },
  { key: racksKey(list.userId, list.householdId), ...list.racks },
];

/**
 * The answers of one wine's page, held against the places of that list (`withPlaces`). None when the places know a bottle
 * the page does not.
 */
export function wineEntries(list: SavedList, { page, insight, extras }: SavedWine): CopyEntry[] {
  const data = withPlaces(page, list.racks);
  if (!data) return [];
  const { userId, householdId } = list;
  const id = data.vintageId;
  return [
    { key: wineKey(userId, householdId, id), at: page.at, data },
    ...(insight ? [{ key: wineInsightKey(userId, householdId, id), ...insight }] : []),
    ...(extras ? [{ key: wineExtrasKey(userId, householdId, id), ...extras }] : []),
  ];
}
