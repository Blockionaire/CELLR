import { z } from "zod";
import type { DrinkPhase } from "./drink-window";
import type { ImageRef } from "./image";
import type { BottleArtRef } from "./bottle-library";
import { MAX_GRAPE_LENGTH, MAX_GRAPES, readGrapes, TOO_MANY_GRAPES } from "./grapes";
import { countsIn, purchasePriceStart, type Uncounted } from "./money";
import type { Reservation } from "./insights";
import type { RatingSummary, TastingView } from "./tasting";
import type { Worth } from "./worth";

// ---- Vocabulary ---------------------------------------------------------------------------------
// These mirror the database enums (public.wine_type, public.location_kind). Add-only evolution.

export const WINE_TYPES = [
  "red",
  "white",
  "rose",
  "sparkling",
  "orange",
  "dessert",
  "fortified",
] as const;
export type WineType = (typeof WINE_TYPES)[number];

export const STORAGE_KINDS = ["fridge", "rack", "cabinet", "shelving", "wall", "other"] as const;
export type StorageKind = (typeof STORAGE_KINDS)[number];

/** Countries offered in the "new wine" form (ISO 3166-1 alpha-2), the big wine nations first. */
export const WINE_COUNTRIES = [
  "FR",
  "IT",
  "ES",
  "PT",
  "DE",
  "AT",
  "CH",
  "US",
  "AR",
  "CL",
  "AU",
  "NZ",
  "ZA",
  "GR",
  "HU",
  "SI",
  "HR",
  "RO",
  "GE",
  "LB",
  "UY",
  "BR",
  "CA",
  "BG",
  "CZ",
  "SK",
  "IL",
  "TR",
  "MD",
  "CN",
  "JP",
  "GB",
  "NL",
  "BE",
  "LU",
  "MX",
  "PE",
] as const;

/** One add-bottle action creates at most this many physical bottles (a case of 12, a few of those). */
export const MAX_BOTTLES_PER_ADD = 36;

// ---- Text normalisation ---------------------------------------------------------------------------

/** Letters that Unicode decomposition does not split but PostgreSQL's `unaccent` still folds. */
const FOLDS: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  ł: "l",
  þ: "th",
  ħ: "h",
  ı: "i",
};

/**
 * Same result as the database's `private.normalize_text`: lower-case, accents stripped, every run of
 * non-letters/digits collapsed to one space. ("Marqués de Riscal – Reserva" → "marques de riscal reserva")
 * Used to recognise "the same wine" when typed slightly differently. A SQL test pins the two together.
 */
export function normalizeText(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[ßæœøđðłþħı]/g, (c) => FOLDS[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// ---- Money ----------------------------------------------------------------------------------------

export const MAX_PRICE_CENTS = 10_000_000; // 100,000.00

/**
 * "24.50", "24,5", "€ 24", "1.234,50", "1,234.50" → whole cents. Blank → null. Anything that is not a
 * plain amount → `undefined`, so a form can tell "left blank" from "mistyped".
 * A lone separator followed by exactly three digits ("1.234") reads as thousands, not decimals.
 */
export function parseMoneyToCents(text: string): number | null | undefined {
  if (text.trim() === "") return null;
  const cleaned = text.replace(/[^\d.,]/g, "");
  if (!/\d/.test(cleaned)) return undefined;

  const lastSep = Math.max(cleaned.lastIndexOf("."), cleaned.lastIndexOf(","));
  let whole = cleaned;
  let fraction = "";
  if (lastSep !== -1) {
    const sep = cleaned.charAt(lastSep);
    const other = sep === "." ? "," : ".";
    const head = cleaned.slice(0, lastSep);
    const tail = cleaned.slice(lastSep + 1);
    const sepCount = cleaned.split(sep).length - 1;
    const thousands = tail.length === 3 && !cleaned.includes(other) && head !== "" && head !== "0";
    if (thousands) {
      whole = cleaned.replace(/[.,]/g, "");
    } else {
      if (tail.length > 2 || (sepCount > 1 && !cleaned.includes(other))) return undefined;
      whole = head.replace(/[.,]/g, "");
      fraction = tail;
    }
  }
  const cents = Number(whole || "0") * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= MAX_PRICE_CENTS ? cents : undefined;
}

// ---- Wine ---------------------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? undefined : v))
    .optional();

export const CountryCodeSchema = z.string().regex(/^[A-Z]{2}$/, "Use a 2-letter country code.");

/**
 * A wine's grapes, under the names they are kept by ("Shiraz" becomes Syrah). One we do not know is left out and never
 * a reason to refuse the wine: the form has said so already, and an app may know a grape its server does not yet.
 */
const GrapesSchema = z
  .array(z.string().max(MAX_GRAPE_LENGTH))
  .max(MAX_GRAPES)
  .transform((written): string[] | undefined => {
    const { names } = readGrapes(written);
    // none of them known is not "no grapes": what the wine has stays
    return written.length > 0 && names.length === 0 ? undefined : names;
  });

/** A wine's grapes in an edit, as written: one that is not known is refused by the service, never left out unsaid. */
const EditedGrapesSchema = (most: number) =>
  z
    .array(z.string().trim().max(MAX_GRAPE_LENGTH))
    .max(most, TOO_MANY_GRAPES)
    .transform((written) => written.filter((g) => g !== ""));

export const CreateWineSchema = z.object({
  producer: z.string().trim().min(1, "Who makes it?").max(120),
  name: z.string().trim().min(1, "What is it called?").max(160),
  type: z.enum(WINE_TYPES),
  countryCode: CountryCodeSchema.optional(),
  region: optionalText(120),
  /** As printed, or as the person typed it. Absent from older apps: the wine then has none, as before. */
  appellation: optionalText(160),
  /** Absent from older apps. A wine that has grapes already keeps those. */
  grapes: GrapesSchema.optional(),
  /**
   * R-27 (Sprint 004C): the external source's record the person started from. The server keeps where the wine's
   * data came from, only while that source may be shown; it never changes which wine is created or found.
   */
  sourceRecordId: z.uuid().optional(),
});
export type CreateWine = z.infer<typeof CreateWineSchema>;

// ---- Bottles ------------------------------------------------------------------------------------

/** A calendar year, or null for non-vintage. */
export const VintageYearSchema = z.number().int().min(1800).max(2100).nullable();

/** The youngest vintage there can be today, wherever the person is: the year it is in the first time zone. */
export const latestVintage = (now: Date = new Date()): number =>
  new Date(now.getTime() + 14 * 60 * 60 * 1000).getUTCFullYear();

/** The one thing about a wine that is refused rather than asked about (field-checks.ts). */
export const FUTURE_VINTAGE = "That vintage is still to come. Check the year.";

/** The vintage of a bottle somebody has: one that is still to come cannot be. */
export const BottleYearSchema = VintageYearSchema.refine(
  (year) => year === null || year <= latestVintage(),
  FUTURE_VINTAGE,
);

export const AddBottlesSchema = z
  .object({
    wineId: z.uuid(),
    year: BottleYearSchema,
    quantity: z.number().int().min(1).max(MAX_BOTTLES_PER_ADD),
    /** Where they go. null = not placed yet. With a place, bottles take the next free spots in order. */
    locationId: z.uuid().nullable().default(null),
    /** Price paid PER BOTTLE, in the household's currency. */
    priceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).nullable().default(null),
    purchasedAt: z.iso.date().nullable().default(null),
    /** The shop or merchant. */
    purchasedFrom: z
      .string()
      .trim()
      .max(120)
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .optional(),
    formatMl: z.number().int().min(100).max(30000).default(750),
    /** A label photo already uploaded (from a scan or the camera); bottles of a known vintage share its photo. */
    imageId: z.uuid().optional(),
    /**
     * The exact spot for the first bottle (an empty spot tapped in a rack). Needs a place; the other bottles take
     * the next free spots. A spot that is taken or outside the place is refused, never swapped for another.
     */
    slot: z
      .object({ row: z.number().int().min(1).max(30), col: z.number().int().min(1).max(30) })
      .optional(),
    /**
     * A key the client makes up once per "add" (a UUID) and sends again when it retries: the same key never adds
     * the bottles twice, the answer of the first time comes back instead (`replayed`), also when the retry asks for
     * something else (`replayedDifferent`). Without it: as before.
     */
    idempotencyKey: z.uuid().optional(),
  })
  .refine((v) => v.slot === undefined || v.locationId !== null, {
    message: "A place needs a shelf and a position.",
    path: ["slot"],
  });
export type AddBottles = z.infer<typeof AddBottlesSchema>;

// ---- Storage ------------------------------------------------------------------------------------

export const CreateStorageSchema = z.object({
  label: z.string().trim().min(1, "Give it a name.").max(40),
  kind: z.enum(STORAGE_KINDS).default("fridge"),
  /** Shelves (rows). */
  rows: z.number().int().min(1).max(30),
  /** Positions per shelf (columns). */
  cols: z.number().int().min(1).max(30),
});
export type CreateStorage = z.infer<typeof CreateStorageSchema>;

/** Rename, re-kind or resize a place. A place cannot shrink past bottles still standing in it. */
export const UpdateStorageSchema = z
  .object({
    label: z.string().trim().min(1, "Give it a name.").max(40),
    kind: z.enum(STORAGE_KINDS),
    rows: z.number().int().min(1).max(30),
    cols: z.number().int().min(1).max(30),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type UpdateStorage = z.infer<typeof UpdateStorageSchema>;

// ---- Read models (what /api/v1 returns) ------------------------------------------------------------

export interface WineSummary {
  id: string;
  producer: string;
  name: string;
  type: WineType;
  countryCode: string | null;
  region: string | null;
  /** A wine of the shared, curated catalogue (canonical): the same identity in every household. */
  catalog?: boolean;
  /** Other verified names of this wine (catalogue wines only). */
  aliases?: string[];
}

export interface StorageUnitView {
  id: string;
  label: string;
  kind: StorageKind;
  rows: number;
  cols: number;
  capacity: number;
  used: number;
  free: number;
}

/** Where a wine stands in its (estimated) drinking window. */
export interface DrinkSummary {
  phase: DrinkPhase;
  /** Calendar years of the estimated window, or null when there is none (non-vintage). */
  from: number | null;
  until: number | null;
  /** Lower = more pressing to open. */
  urgency: number;
  /** Years until the window opens (negative once it has) and until it closes. */
  yearsUntilOpen: number | null;
  yearsLeft: number | null;
  /** 0 = start of the window, 1 = end (below/above when not yet / past). */
  position: number | null;
  /** Where the window comes from: the style table, the AI's knowledge of the wine, or the household's own. */
  source: "estimate" | "ai" | "own";
  /** The window is about this very wine (AI or own), so it may say "drink soon" (see `assessDrink`). */
  reliable: boolean;
  /** Only the rough table had a window, and it put the wine late: "not enough information" (see `assessDrink`). */
  uncertain: boolean;
}

/** One card in the cellar: one vintage of one wine, however many bottles of it are in the house. */
/** How many bottles of one size (in ml). */
export interface BottleFormatCount {
  ml: number;
  count: number;
}

export interface CellarItem {
  vintageId: string;
  wineId: string;
  producer: string;
  wineName: string;
  type: WineType;
  year: number | null;
  region: string | null;
  /** The appellation, where the catalogue records one. */
  appellation?: string | null;
  countryCode: string | null;
  /** Bottles of this vintage currently in the cellar. */
  count: number;
  /**
   * The bottle sizes, only when not every one of them is a standard 75 cl bottle: how many there are of each size
   * (in ml), largest first. Absent: all `count` bottles are 75 cl. Counting wine for guests reads it (a magnum
   * pours two bottles, a half bottle half of one).
   */
  formats?: BottleFormatCount[];
  /** Distinct storage places holding them (labels), in order of appearance. */
  places: string[];
  /** Bottles with no place yet. */
  unplaced: number;
  /** The label photo, when there is one. */
  image: ImageRef | null;
  /** The wine's published 2D bottle picture (the library's), shown before anything else when there is one. */
  art?: BottleArtRef | null;
  /** Whether the signed-in person has starred this wine (personal, not shared with the household). */
  favorite: boolean;
  /** What the household thought of it, or null while nobody has rated it. */
  rating: RatingSummary | null;
  /** When to drink it (an estimate: see drink-window). */
  drink: DrinkSummary;
  /** Some of these bottles are kept for an occasion. */
  reserved?: Reservation | null;
  /** Its grapes, each by one name, only to search by. Only in the cellar's own list. */
  grapes?: string[];
  /**
   * What the household wrote about it (its bottles, its tastings), only to search by: whole, unless the answer says
   * `notesCut`. Only in the cellar's own list.
   */
  notes?: string[];
  /** What its bottles are worth together (worth.ts). Only in the cellar's own list; absent when it could not be read. */
  worth?: Worth;
}

export interface CellarView {
  items: CellarItem[];
  /** The household's currency, which every `worth` is in. Only in the cellar's own list. */
  currency?: string;
  /** The other names of the grapes in `items` ("Syrah": "Shiraz"), once for the whole list. */
  grapeNames?: Record<string, string[]>;
  /** So much was written that the longest `notes` are here by their beginning only; a screen that searches says so. */
  notesCut?: boolean;
  /** Total bottles currently in the cellar (the sum of every item's count). */
  bottleCount: number;
}

/** A bottle that was opened: what it was and when. */
export interface OpenedEntry {
  bottleId: string;
  vintageId: string;
  producer: string;
  wineName: string;
  type: WineType;
  year: number | null;
  openedAt: string;
  /** The signed-in person's stars for it (1..10), or null if they have not rated it. */
  myScore: number | null;
  /** The signed-in person has said something about it (stars, words or a note). */
  rated: boolean;
}

/** A bottle that has left the cellar: opened, given away, or removed. */
export interface HistoryItem {
  bottleId: string;
  vintageId: string;
  producer: string;
  wineName: string;
  type: WineType;
  year: number | null;
  status: "opened" | "gifted" | "removed";
  /** When: the day it was opened, else when it left. */
  at: string;
  /** The signed-in person's stars for it (1..10), or null. */
  myScore: number | null;
}

export interface HistoryView {
  /** Newest first. */
  items: HistoryItem[];
}

/** Everything the Home screen shows, in one go. */
export interface HomeView {
  /** When this was put together (ISO), so "3 days ago" is measured against the same clock everywhere. */
  generatedAt: string;
  bottleCount: number;
  wineCount: number;
  /** Sum of the known purchase prices of the bottles in the cellar, or null when none is known. */
  valueCents: number | null;
  /** How many bottles that sum is built from (the rest have no price recorded). */
  pricedCount: number;
  currency: string | null;
  /**
   * Bottles priced in another currency than the household's, per currency: left out of that sum, never added in
   * (money.ts). Absent from older servers.
   */
  uncounted?: Uncounted[];
  /** Spots across all storage places, and how many are taken. */
  capacity: number;
  used: number;
  /** Bottles in the cellar that have no place yet. */
  unplaced: number;
  /** Newest additions first. */
  recentlyAdded: CellarItem[];
  /** The ones to open first: at the end of their window or past it, most pressing first (at most three). */
  drinkSoon: CellarItem[];
  /** In their best years now, the ones closest to the end of them first (at most three). */
  atPeak: CellarItem[];
  /** Newest first. */
  recentlyOpened: OpenedEntry[];
  /** My own ratings in this household, for the way to Ratings: different wines rated and their mean (stars). */
  myRatings?: { wines: number; average: number | null };
  /**
   * Wines of this cellar with a published 2D bottle picture, for the Tonight hero (at most two, see `heroArtWines`).
   * Never a photo: a wine without such a picture is not here.
   */
  heroArt?: CellarItem[];
  /**
   * The wines Home may put forward as tonight's bottle, the best suggestion first (at most three, see
   * `tonightWines`). Never a wine past its window: those stay in `drinkSoon`, as something to look at.
   */
  tonight?: CellarItem[];
}

/** How many wines count as "recently added" for the hero (the same eight Home lists). */
const RECENT = 8;

/**
 * The bottles for Home's Tonight hero: only wines in the cellar that have a published 2D bottle picture (`art`),
 * never a photo. First the ones to open now (at the end of their window, or past it, then at their best: only when
 * the window is about this very wine, as Home's own lists), most pressing first; then the most recently added; then
 * any other, newest first. `items` comes newest first, as the cellar lists them.
 */
export function heroArtWines(items: readonly CellarItem[], max = 2): CellarItem[] {
  const tier = (item: CellarItem, index: number) =>
    item.drink.reliable &&
    (item.drink.phase === "ready" || item.drink.phase === "past" || item.drink.phase === "peak")
      ? 0
      : index < RECENT
        ? 1
        : 2;
  return items
    .map((item, index) => ({ item, index, tier: tier(item, index) }))
    .filter(({ item }) => Boolean(item.art))
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        (a.tier === 0 ? a.item.drink.urgency - b.item.drink.urgency : 0) ||
        a.index - b.index,
    )
    .slice(0, max)
    .map(({ item }) => item);
}

/**
 * The wines Home may put forward as tonight's bottle, the best suggestion first. A suggestion is a positive one, so
 * it is another list than the one of urgency (`drinkSoon`): a wine past its window is the most pressing to open, and
 * for that very reason not the one to recommend. Only a window about this very wine counts (`drink.reliable`), as
 * everywhere Home says when to drink.
 *
 *  1. at its best, the ones closest to the end of their best years first (the order of `atPeak`);
 *  2. to drink soon and still inside its window, most pressing first (the order of `drinkSoon`);
 *  3. inside its window and still opening up, the furthest along first.
 *
 * In each group that is the wine furthest along its stretch of the window: the same order `atPeak` has, and the one
 * urgency gives the wines to drink soon. Not suggested: a wine past its window, one whose window has not opened
 * yet, and one without a reliable window. With none left, Home asks its question instead. Ties keep the cellar's own
 * order (newest first).
 */
export function tonightWines(items: readonly CellarItem[], max = 3): CellarItem[] {
  const TIER: Partial<Record<CellarItem["drink"]["phase"], number>> = {
    peak: 0,
    ready: 1,
    developing: 2,
  };
  return items
    .flatMap((item) => {
      const tier = item.drink.reliable ? TIER[item.drink.phase] : undefined;
      return tier === undefined ? [] : [{ item, tier }];
    })
    .sort((a, b) => a.tier - b.tier || (b.item.drink.position ?? 0) - (a.item.drink.position ?? 0))
    .slice(0, max)
    .map(({ item }) => item);
}

export interface AddBottlesResult {
  wine: WineSummary;
  vintageId: string;
  year: number | null;
  bottleIds: string[];
  placed: number;
  unplaced: number;
  /** Label of the storage unit they were placed in, if any. */
  placeLabel: string | null;
  /** The spot the first bottle took, when an exact spot was asked for. */
  firstSlot?: { row: number; col: number } | null;
  /** True when this answers a repeated request (same `idempotencyKey`): these bottles were added the first time. */
  replayed?: boolean;
  /**
   * True (always together with `replayed`) when the repeated request asked for something else than the first one:
   * another quantity, place, price, year… Nothing was added or changed now. Everything in this answer describes the
   * bottles as they WERE added the first time, so the screen can say "these bottles were already added, as shown".
   */
  replayedDifferent?: boolean;
  /**
   * The server decides about this wine's AI profile itself (CELLR_AUTO_PROFILE, docs/AUTO-PROFILE.md): the client
   * never pays for one unasked; it offers the button. Absent: the client decides, as before.
   */
  autoProfile?: boolean;
  /**
   * Only with `autoProfile`: the server really started writing this wine's profile after the add. The client says it
   * is being written and reads it again for a while (`serverProfileWaitMs`); it may still not come (the budget,
   * the person's share), and then the button is back. Absent: nothing was started (not the wine's first bottles, a
   * replay, past the ceiling).
   */
  profileWriting?: boolean;
}

// ---- Presentation helpers (pure) --------------------------------------------------------------------

/** "2019", or "NV" for non-vintage. */
export const formatVintage = (year: number | null): string => (year === null ? "NV" : String(year));

/** Case-insensitive, accent-insensitive "does every word typed appear in the card's text?" */
export function matchesSearch(haystack: readonly string[], query: string): boolean {
  const words = normalizeText(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const text = normalizeText(haystack.join(" "));
  return words.every((w) => text.includes(w));
}

/**
 * What a wine of the cellar is found by, on the web and in the app alike: who made it, its name, year, region,
 * appellation, country (in words), grapes, places, and what the household wrote about it.
 */
export const cellarSearchFields = (
  item: CellarItem,
  country: string | null,
  grapeNames: Readonly<Record<string, readonly string[]>> = {},
): string[] => [
  item.producer,
  item.wineName,
  formatVintage(item.year),
  item.region ?? "",
  item.appellation ?? "",
  country ?? "",
  ...(item.grapes ?? []).flatMap((grape) => [grape, ...(grapeNames[grape] ?? [])]),
  ...item.places,
  ...(item.notes ?? []),
];

/** Each wine's searchable text by vintage, normalised once per answer rather than once per keystroke. */
export type CellarSearchIndex = ReadonlyMap<string, string>;

export const cellarSearchIndex = (
  items: readonly CellarItem[],
  /** The country in the person's language. */
  country: (code: string | null) => string | null,
  /** The other names of the grapes (`CellarView.grapeNames`). */
  grapeNames?: Readonly<Record<string, readonly string[]>>,
): CellarSearchIndex =>
  new Map(
    items.map((item) => [
      item.vintageId,
      normalizeText(cellarSearchFields(item, country(item.countryCode), grapeNames).join(" ")),
    ]),
  );

/** The wines in which every word typed appears (`matchesSearch`, over the index). */
export function searchCellar<T extends Pick<CellarItem, "vintageId">>(
  items: readonly T[],
  index: CellarSearchIndex,
  query: string,
): readonly T[] {
  const words = normalizeText(query).split(" ").filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((item) => {
    const text = index.get(item.vintageId) ?? "";
    return words.every((word) => text.includes(word));
  });
}

// ---- Bottle actions: open, move, restore, remove -----------------------------------------------------

export const BOTTLE_STATUSES = ["in_cellar", "opened", "gifted", "removed"] as const;
export type BottleStatus = (typeof BOTTLE_STATUSES)[number];

const SlotNumberSchema = z.number().int().min(1).max(30);

/** A place and a spot in it — or nothing at all ("not placed"). All three move together. */
const PlacementSchema = z
  .object({
    locationId: z.uuid().nullable().default(null),
    row: SlotNumberSchema.nullable().default(null),
    col: SlotNumberSchema.nullable().default(null),
  })
  .refine(
    (p) => (p.locationId === null) === (p.row === null) && (p.row === null) === (p.col === null),
    "A place needs a shelf and a position.",
  );

/** A spot that is taken: a place, a shelf and a position, all three. */
const SpotSchema = z.object({
  locationId: z.uuid(),
  row: SlotNumberSchema,
  col: SlotNumberSchema,
});
export type Spot = z.infer<typeof SpotSchema>;

export const BottleActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open") }),
  /** Leaves the cellar: for good ("removed": a mistake, a broken bottle) or given away ("gifted"). Either can be undone. */
  z.object({
    action: z.literal("remove"),
    reason: z.enum(["removed", "gifted"]).optional(),
  }),
  /**
   * To a free spot, or off its spot. `from: "unplaced"` says the bottle was seen without a place: when someone gave it
   * one meanwhile, nothing changes (409). Left out: from wherever it is.
   */
  z.object({
    action: z.literal("move"),
    to: PlacementSchema,
    from: z.literal("unplaced").optional(),
  }),
  /** Undo for "open" / "remove": back in the cellar, in `to` if it is still free. */
  z.object({
    action: z.literal("restore"),
    to: PlacementSchema.default({ locationId: null, row: null, col: null }),
  }),
  /**
   * Trades places with another placed bottle, both at once. `expected` is where the two were seen: if either has
   * moved since (someone else in the household), nothing changes. Undo is the same swap with the new places.
   */
  z.object({
    action: z.literal("swap"),
    with: z.uuid(),
    expected: z.object({ self: SpotSchema, other: SpotSchema }),
  }),
  /** Corrects this one bottle's year (null = non-vintage): it moves to that vintage of the same wine. */
  z.object({ action: z.literal("setYear"), year: BottleYearSchema }),
]);
export type BottleAction = z.infer<typeof BottleActionSchema>;

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable();

/** Fields a person can correct on a wine they added themselves. The colour is fixed. */
export const UpdateWineSchema = z
  .object({
    /**
     * Who made it, when `producerEditable` says that it can be corrected. Never without `producerWas`. What was looked up
     * for the other maker (the AI profile, the prices) goes with it.
     */
    producer: z.string().trim().min(1, "Who makes it?").max(120),
    /** The producer the person saw: another by now means somebody else changed it, and nothing is written. */
    producerWas: z.string().max(240),
    name: z.string().trim().min(1, "What is it called?").max(160),
    region: nullableText(120),
    countryCode: CountryCodeSchema.nullable(),
    appellation: nullableText(160),
    /** Grapes the wine has after this edit. One it had that is not in the list stays: see `grapesRemoved`. */
    grapes: EditedGrapesSchema(MAX_GRAPES),
    /**
     * The grapes the person took out, by the names the server gave them. Only these go. An app from before this field
     * never takes a grape off a wine: its list also lacks the grapes it does not know, and nothing tells the two apart.
     */
    grapesRemoved: EditedGrapesSchema(2 * MAX_GRAPES), // a wine can have more than it may get
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.")
  .refine((v) => (v.producer === undefined) === (v.producerWas === undefined), {
    message: "Nothing to update.",
    path: ["producer"],
  });
export type UpdateWine = z.infer<typeof UpdateWineSchema>;

/** What was paid and where: applies to every bottle of the vintage that is still in the cellar. */
export const UpdatePurchaseSchema = z
  .object({
    priceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).nullable(),
    purchasedAt: z.iso.date().nullable(),
    purchasedFrom: nullableText(120),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type UpdatePurchase = z.infer<typeof UpdatePurchaseSchema>;

/** "What you paid" as a form holds it: words as typed. The shop always starts empty (it is not read back). */
export interface PurchaseDraft {
  price: string;
  /** YYYY-MM-DD, or blank. */
  date: string;
  shop: string;
}

const sameValue = <T>(list: readonly T[]): T | null =>
  list.length > 0 && list.every((v) => v === list[0]) ? (list[0] ?? null) : null;

type PurchasedBottle = Pick<BottleView, "priceCents" | "purchasedAt"> & {
  currency?: string | null;
};

/**
 * What the bottles share, as the form starts with it, and whether their prices differ (then the price is empty). With
 * the household's `currency` (the one an edited price is saved in), a price every bottle shares in ANOTHER currency is
 * not offered either: the field starts empty, `otherCurrency` names that currency, and an empty field keeps the price
 * (money.ts, `purchasePriceStart`). One currency: exactly as without it.
 */
export function purchaseDraftOf(
  bottles: readonly PurchasedBottle[],
  currency: string | null = null,
): {
  draft: PurchaseDraft;
  pricesDiffer: boolean;
  otherCurrency: string | null;
} {
  const start = purchasePriceStart(bottles, currency);
  return {
    draft: {
      price: start.cents === null ? "" : (start.cents / 100).toFixed(2),
      date: sameValue(bottles.map((b) => b.purchasedAt)) ?? "",
      shop: "",
    },
    pricesDiffer: start.keepWhenEmpty && start.otherCurrency === null,
    otherCurrency: start.otherCurrency,
  };
}

/**
 * Only what the person changed, for `UpdatePurchaseSchema` to check; null when nothing was. A price or date that was
 * emptied is cleared (null), except a price left empty because the bottles' prices differ, or because they share one
 * in another currency than the household's: those are kept, with their currency. "price" when what was typed does
 * not read as money.
 */
export function purchaseChanges(
  bottles: readonly PurchasedBottle[],
  draft: PurchaseDraft,
  currency: string | null = null,
): UpdatePurchase | null | "price" {
  const { draft: before } = purchaseDraftOf(bottles, currency);
  const start = purchasePriceStart(bottles, currency);
  const cents = parseMoneyToCents(draft.price);
  if (cents === undefined) return "price";
  const changes: UpdatePurchase = {};
  if (cents !== start.cents && !(start.keepWhenEmpty && cents === null)) changes.priceCents = cents;
  if (draft.date !== before.date) changes.purchasedAt = draft.date === "" ? null : draft.date;
  if (draft.shop.trim() !== "") changes.purchasedFrom = draft.shop;
  return Object.keys(changes).length > 0 ? changes : null;
}

/**
 * The purchase form over the bottles it was opened with: what it starts with, and what a draft changes against THOSE
 * bottles. The page may fetch them again while the form is open; compared with the new ones, a price nobody touched
 * would count as changed and put the old price back over another member's new one.
 */
export function purchaseForm(
  bottles: readonly PurchasedBottle[],
  currency: string | null = null,
): {
  draft: PurchaseDraft;
  pricesDiffer: boolean;
  otherCurrency: string | null;
  changes: (draft: PurchaseDraft) => ReturnType<typeof purchaseChanges>;
} {
  const opened = bottles.map(({ priceCents, purchasedAt, currency: own }) => ({
    priceCents,
    purchasedAt,
    currency: own ?? null,
  }));
  return {
    ...purchaseDraftOf(opened, currency),
    changes: (draft) => purchaseChanges(opened, draft, currency),
  };
}

/** Starring a wine is personal: it is yours alone, even in a shared household. */
/** Fold a duplicate wine into the right one: everything kept about it moves over, and it disappears. */
export const MergeWineSchema = z.object({
  intoWineId: z.uuid(),
  /** The vintage the person is looking at, so the answer can point at where it went. */
  year: VintageYearSchema.default(null),
});
export type MergeWine = z.infer<typeof MergeWineSchema>;

/** The wines one could be merged into: every other one, by its name or producer, at most 30 at a time. */
export const mergeCandidates = <T extends { id: string; name: string; producer: string }>(
  wines: readonly T[],
  wineId: string,
  query: string,
): T[] =>
  wines
    .filter((w) => w.id !== wineId)
    .filter((w) => query.trim() === "" || matchesSearch([w.name, w.producer], query))
    .slice(0, 30);

export interface MergeWineResult {
  /** How many bottles moved. */
  moved: number;
  wineId: string;
  /** Where the vintage the person was looking at is now. */
  vintageId: string;
}

/** What a merge can take away for good, of the wine that goes, beyond what the screen always says. */
export interface MergeLosses {
  /** The wine that stays is one of the shared catalogue: no household's facts are ever added to it. */
  shared: boolean;
  /** This wine's grapes (or their shares) are not those of the wine that stays, and are not kept. */
  grapes: boolean;
  /** The same for the alcohol of at least one of its years. */
  alcohol: boolean;
  /** The person's own published reviews, which go when their tasting moves. Someone else's refuses the merge (0096). */
  reviews: number;
}

/** A wine's facts as a merge compares them. */
export interface MergeFacts {
  shared: boolean;
  grapes: readonly { id: number; pct: number | null }[];
  years: readonly { year: number | null; abv: number | null }[];
}

/**
 * What `merge_wines` (0096) does not keep of `source`: a wine of the household is only filled where it is empty, and a
 * catalogue wine never. What both have alike is not lost.
 */
export function mergeFactsLost(
  source: MergeFacts,
  target: MergeFacts,
): Pick<MergeLosses, "shared" | "grapes" | "alcohol"> {
  const fills = !target.shared;
  const kept = new Map(target.grapes.map((g) => [g.id, g.pct]));
  const grapes =
    !(fills && target.grapes.length === 0) &&
    source.grapes.some((g) => !kept.has(g.id) || (g.pct !== null && g.pct !== kept.get(g.id)));
  const alcohol = source.years.some(({ year, abv }) => {
    if (abv === null) return false;
    const there = target.years.find((y) => y.year === year)?.abv ?? null;
    return there === null ? !fills : there !== abv;
  });
  return { shared: target.shared, grapes, alcohol };
}

/** Which of the two the screen names, or null when neither is lost. */
export const mergeLostFacts = (
  losses: Pick<MergeLosses, "grapes" | "alcohol">,
): "both" | "grapes" | "alcohol" | null =>
  losses.grapes && losses.alcohol
    ? "both"
    : losses.grapes
      ? "grapes"
      : losses.alcohol
        ? "alcohol"
        : null;

export const SetFavoriteSchema = z.object({ favorite: z.boolean() });
export type SetFavorite = z.infer<typeof SetFavoriteSchema>;

export interface BottleView {
  id: string;
  status: BottleStatus;
  locationId: string | null;
  locationLabel: string | null;
  row: number | null;
  col: number | null;
  priceCents: number | null;
  currency: string | null;
  purchasedAt: string | null;
  addedAt: string;
  openedAt: string | null;
  /** Its size in millilitres (750 for an ordinary bottle), so that "the same again" is the same size. */
  formatMl?: number;
}

export interface WineDetail extends WineSummary {
  appellation: string | null;
  /** The grapes kept with the wine, the largest share first. Absent from older servers and saved copies. */
  grapes?: string[];
  /** Whether the signed-in person has starred this wine. */
  favorite: boolean;
  /** The server can correct who made this wine (migration 0100, a wine of the household's own). Absent: no field for it. */
  producerEditable?: boolean;
}

/** One vintage of one wine: what you own, where it is, what it cost, and what you have already opened. */
export interface VintageDetail {
  vintageId: string;
  /** When to drink it (an estimate), from this wine's region, colour, label words and what it cost. */
  drink: DrinkSummary;
  wine: WineDetail;
  year: number | null;
  /** The label photo, when there is one. */
  image: ImageRef | null;
  /** The wine's published 2D bottle picture, when there is one. */
  art?: BottleArtRef | null;
  /** The back label's photo, when there is one. */
  backImage: ImageRef | null;
  /** In the cellar now, in a stable order: placed ones by place, shelf and position, then unplaced. */
  bottles: BottleView[];
  /** The most recently opened ones, newest first. */
  opened: BottleView[];
  /** What people in the household said about it, newest first. */
  tastings: TastingView[];
  /**
   * Mean of the known prices of the bottles in the cellar, in the household's currency (`currency`), or null when
   * none is known.
   */
  averagePriceCents: number | null;
  currency: string | null;
  /**
   * Bottles in the cellar priced in another currency, per currency: left out of that mean (money.ts). Each bottle
   * still shows its own price. Absent from older servers.
   */
  uncounted?: Uncounted[];
}

export interface BottleActionResult {
  bottle: BottleView;
  /** Where it was before the action, so the caller can offer Undo. */
  previous: { locationId: string | null; row: number | null; col: number | null };
  /** After "setYear": the vintage the bottle now belongs to (its page). */
  vintageId?: string;
}

/** Placed bottles by place, shelf and position; bottles without a place last. Never mutates its input. */
export function orderBottles<
  T extends Pick<BottleView, "locationLabel" | "row" | "col" | "addedAt">,
>(bottles: readonly T[]): T[] {
  return [...bottles].sort((a, b) => {
    const placedA = a.locationLabel !== null;
    const placedB = b.locationLabel !== null;
    if (placedA !== placedB) return placedA ? -1 : 1;
    return (
      (a.locationLabel ?? "").localeCompare(b.locationLabel ?? "") ||
      (a.row ?? 0) - (b.row ?? 0) ||
      (a.col ?? 0) - (b.col ?? 0) ||
      a.addedAt.localeCompare(b.addedAt)
    );
  });
}

/** "Wine fridge ×2, Cabinet ×1, Not placed ×1" as data: [{label, count}], placed first. */
export function summarizePlaces(
  bottles: readonly Pick<BottleView, "locationLabel">[],
): Array<{ label: string | null; count: number }> {
  const counts = new Map<string | null, number>();
  for (const b of bottles) counts.set(b.locationLabel, (counts.get(b.locationLabel) ?? 0) + 1);
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) =>
      a.label === null ? 1 : b.label === null ? -1 : a.label.localeCompare(b.label),
    );
}

/**
 * The bottles in the cellar grouped by place, for the wine's page: each place with its bottles by shelf and
 * position, then the bottles that have no place yet (label null), so no spot is ever left out or merged.
 */
export function groupBottlesByPlace<B extends Pick<BottleView, "locationLabel" | "row" | "col">>(
  bottles: readonly B[],
): Array<{ label: string | null; bottles: B[] }> {
  return summarizePlaces(bottles).map(({ label }) => ({
    label,
    bottles: bottles
      .filter((b) => b.locationLabel === label)
      .sort((a, b) => (a.row ?? 0) - (b.row ?? 0) || (a.col ?? 0) - (b.col ?? 0)),
  }));
}

/**
 * Where a wine's bottles are, in a word, for a card: the first place and how many other places there are
 * ("Wine fridge +1"); bottles without a place count as one more place. `first` is null when none has a place.
 */
export function placeSummary(
  places: readonly string[],
  unplaced: number,
): { first: string | null; more: number } {
  const all: Array<string | null> = [...places, ...(unplaced > 0 ? [null] : [])];
  return { first: all[0] ?? null, more: Math.max(0, all.length - 1) };
}

/**
 * Where this vintage's bottles are, exactly, for the wine's page: every place by its stable id (in the order the page
 * lists them), every bottle's own spot, and how many have no place yet. Nothing is merged: two bottles on one shelf
 * are two spots, and a place's name never stands in for bottles that are elsewhere.
 */
export interface WhereSummary {
  /** The places holding bottles of it (by id), with how many each. */
  units: Array<{ id: string; label: string; count: number }>;
  /** Every placed bottle, by place, then shelf, then position. */
  spots: Array<Pick<BottleView, "id" | "locationId" | "locationLabel" | "row" | "col">>;
  /** Bottles in the cellar without a place. */
  unplaced: number;
  /** The one bottle there is, when there is exactly one and it has an exact spot. */
  single: Pick<BottleView, "id" | "locationId" | "locationLabel" | "row" | "col"> | null;
}

export function whereSummary(
  bottles: readonly Pick<BottleView, "id" | "locationId" | "locationLabel" | "row" | "col">[],
): WhereSummary {
  const placed = bottles.filter((b) => b.locationId !== null);
  const units: WhereSummary["units"] = [];
  for (const b of placed) {
    const unit = units.find((u) => u.id === b.locationId);
    if (unit) unit.count += 1;
    else units.push({ id: b.locationId!, label: b.locationLabel ?? "", count: 1 });
  }
  units.sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  const order = new Map(units.map((u, i) => [u.id, i]));
  const spots = [...placed].sort(
    (a, b) =>
      order.get(a.locationId!)! - order.get(b.locationId!)! ||
      (a.row ?? 0) - (b.row ?? 0) ||
      (a.col ?? 0) - (b.col ?? 0),
  );
  const only = bottles.length === 1 ? bottles[0]! : null;
  return {
    units,
    spots,
    unplaced: bottles.length - placed.length,
    single:
      only && only.locationId !== null && only.row !== null && only.col !== null ? only : null,
  };
}

/**
 * Mean price of the bottles whose price is known, in whole cents; null if none is. With `currency` (the
 * household's), only prices in it count: amounts of different currencies are never added (money.ts).
 */
export function averagePrice(
  bottles: readonly (Pick<BottleView, "priceCents"> & { currency?: string | null })[],
  currency?: string,
): number | null {
  const known = bottles.flatMap((b) =>
    b.priceCents === null || (currency !== undefined && !countsIn(currency, b.currency))
      ? []
      : [b.priceCents],
  );
  return known.length === 0 ? null : Math.round(known.reduce((s, c) => s + c, 0) / known.length);
}

// ---- History (derived from the bottles themselves) ---------------------------------------------------

export interface HistoryEvent {
  kind: "added" | "opened";
  /** The calendar day, YYYY-MM-DD. */
  day: string;
  count: number;
}

/** "3 bottles added on 3 Oct", "1 opened on 12 Oct" — newest first, same-day actions merged. */
export function historyEvents(
  bottles: readonly Pick<BottleView, "addedAt" | "openedAt">[],
  limit = 8,
): HistoryEvent[] {
  const tally = new Map<string, HistoryEvent>();
  const bump = (kind: HistoryEvent["kind"], iso: string) => {
    const day = iso.slice(0, 10);
    const key = `${kind}:${day}`;
    const existing = tally.get(key);
    if (existing) existing.count += 1;
    else tally.set(key, { kind, day, count: 1 });
  };
  for (const b of bottles) {
    bump("added", b.addedAt);
    if (b.openedAt) bump("opened", b.openedAt);
  }
  return [...tally.values()]
    .sort((a, b) => b.day.localeCompare(a.day) || (a.kind === "opened" ? -1 : 1))
    .slice(0, limit);
}

// ---- Racks: every storage unit with what sits in each spot ----------------------------------------------

/** One physical bottle, as the racks view needs it. `row`/`col` are null while it has no place. */
export interface PlacedBottle {
  bottleId: string;
  vintageId: string;
  producer: string;
  wineName: string;
  type: WineType;
  year: number | null;
  region: string | null;
  countryCode: string | null;
  row: number | null;
  col: number | null;
  /** Its size in millilitres; absent in an answer from before it was sent. */
  formatMl?: number;
  /** The label photo, when there is one. */
  image: ImageRef | null;
  /** The wine's published 2D bottle picture, when there is one. */
  art?: BottleArtRef | null;
}

export interface RackUnit extends StorageUnitView {
  /** Only bottles that have a spot in this unit. */
  bottles: PlacedBottle[];
}

export interface RackView {
  units: RackUnit[];
  /** In the cellar but without a place yet. */
  unplaced: PlacedBottle[];
}
