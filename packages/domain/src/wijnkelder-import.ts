import { z } from "zod";
import { MAX_PRICE_CENTS, normalizeText, type StorageKind, type WineType } from "./cellar";
import { nextFreeSlots } from "./placement";

/**
 * MOVING HOUSE: reads a backup of the old Wijnkelder app and works out, without touching anything, what it
 * would become in CELLR — one wine per wine, one bottle per physical bottle (the old app kept a count),
 * racks with spots, bottles you opened, tasting notes, favourites, the wishlist and what you said a bottle is worth.
 * What CELLR has no field for (grapes, your own drinking window, the occasion, a rack without an exact spot) becomes a
 * readable line in the bottle's note. The plan is shown as a report before a single row is written; what cannot be
 * understood is said so, never guessed in silence.
 */

// ---- Reading the file -----------------------------------------------------------------------------------

const loose = z.record(z.string(), z.unknown());

const BackupSchema = z.object({
  app: z.literal("wijnkelder"),
  versie: z.number().optional(),
  flessen: z.array(loose).default([]),
  notities: z.array(loose).default([]),
  historie: z.array(loose).default([]),
  wenslijst: z.array(loose).optional(),
  instellingen: loose.optional(),
});
export type WijnkelderBackup = z.infer<typeof BackupSchema>;

export type ParsedBackup =
  { ok: true; backup: WijnkelderBackup } | { ok: false; error: "not-json" | "not-wijnkelder" };

export function parseWijnkelderBackup(text: string): ParsedBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "not-json" };
  }
  const parsed = BackupSchema.safeParse(raw);
  return parsed.success
    ? { ok: true, backup: parsed.data }
    : { ok: false, error: "not-wijnkelder" };
}

/**
 * Only what the planner reads. The old app kept label photos inside the backup; those are megabytes the
 * server has no use for, so the browser strips them before sending.
 */
const pick = (r: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(keys.flatMap((k) => (k in r ? [[k, r[k]] as const] : [])));
const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const WINE_KEYS = [
  "naam",
  "producent",
  "land",
  "regio",
  "appellatie",
  "kleur",
  "jaargang",
  "aankoopPrijs",
] as const;
const PLACE_KEYS = ["kelder", "rek", "rij", "vak"] as const;

export function slimWijnkelderBackup(backup: WijnkelderBackup): WijnkelderBackup {
  const snapshot = (v: unknown, keys: readonly string[] = WINE_KEYS) =>
    v && typeof v === "object" ? { momentopname: pick(asRecord(v), keys) } : {};
  const settings = pick(asRecord(backup.instellingen), ["valuta"]);
  return {
    app: "wijnkelder",
    ...("valuta" in settings ? { instellingen: settings } : {}),
    // an empty list and no list are the same backup
    ...(backup.wenslijst?.length
      ? {
          wenslijst: backup.wenslijst.map((w) =>
            pick(w, [
              "naam",
              "producent",
              "land",
              "regio",
              "kleur",
              "jaargang",
              "prijs",
              "winkel",
              "notitie",
            ]),
          ),
        }
      : {}),
    flessen: backup.flessen.map((f) => ({
      ...pick(f, [
        ...WINE_KEYS,
        "id",
        "aantal",
        "formaat",
        "aankoopDatum",
        "leverancier",
        "favoriet",
        "notitie",
        "score",
        "aangemaakt",
        "huidigeWaarde",
        "drinkVanaf",
        "drinkTot",
        "druiven",
      ]),
      ...(f.locatie && typeof f.locatie === "object"
        ? { locatie: pick(asRecord(f.locatie), PLACE_KEYS) }
        : {}),
    })),
    notities: backup.notities.map((n) => ({
      ...pick(n, ["flesId", "datum", "score", "tekst", "geur", "smaak", "opnieuw"]),
      ...snapshot(n.momentopname),
    })),
    historie: backup.historie.map((h) => ({
      ...pick(h, ["type", "flesId", "aantal", "datum", "score", "gelegenheid"]),
      // of the other kinds it is the old app's own sentence, and there are many
      ...(h.type === "gedronken" ? pick(h, ["tekst"]) : {}),
      ...snapshot(h.momentopname, [...WINE_KEYS, "druiven"]),
    })),
  };
}

/**
 * WHICH FILE IT IS: the text both the server's hash (import-once.ts) and the phone's own fingerprint (overlap.ts) are
 * of. FROZEN: exactly these fields, in this order, whatever else a build reads or sends. An older app and a newer
 * website then recognise the same file, and an import kept years ago is still recognised. So a field that is read
 * from now on never comes in here, and nothing is shared with the lists above on purpose; a test pins the result.
 */
const FILE_WINE = [
  ...["naam", "producent", "land", "regio", "appellatie", "kleur", "jaargang", "aankoopPrijs"],
] as const;
const FILE_BOTTLE = [
  ...FILE_WINE,
  ...["id", "aantal", "formaat", "aankoopDatum", "leverancier", "favoriet", "notitie", "score"],
  "aangemaakt",
] as const;
const FILE_PLACE = ["kelder", "rek", "rij", "vak"] as const;
const FILE_NOTE = ["flesId", "datum", "score", "tekst", "geur", "smaak"] as const;
const FILE_EVENT = ["type", "flesId", "aantal", "datum", "score"] as const;

export function wijnkelderFileText(backup: WijnkelderBackup): string {
  const part = (r: Record<string, unknown>, key: string, fields: readonly string[]) =>
    r[key] && typeof r[key] === "object" ? { [key]: pick(asRecord(r[key]), fields) } : {};
  return JSON.stringify({
    app: "wijnkelder",
    flessen: backup.flessen.map((f) => ({
      ...pick(f, FILE_BOTTLE),
      ...part(f, "locatie", FILE_PLACE),
    })),
    notities: backup.notities.map((n) => ({
      ...pick(n, FILE_NOTE),
      ...part(n, "momentopname", FILE_WINE),
    })),
    historie: backup.historie.map((h) => ({
      ...pick(h, FILE_EVENT),
      ...part(h, "momentopname", FILE_WINE),
    })),
  });
}

/** The most a slimmed backup may weigh, in bytes: hosting platforms refuse a request above about 4.5 MB. */
export const MAX_SLIM_BACKUP_BYTES = 3.5 * 1024 * 1024;

/** How many bytes a text takes when it is sent (UTF-8): an é is two, a € three, an emoji four. */
export function utf8Bytes(text: string): number {
  let bytes = text.length;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    // a surrogate pair is two units and four bytes; a lone half is sent as the three-byte replacement character
    if (code >= 0xd800 && code <= 0xdbff && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      bytes += 2;
      i += 1;
    } else if (code > 0x7ff) bytes += 2;
    else if (code > 0x7f) bytes += 1;
  }
  return bytes;
}

/** Whether a slimmed backup is too big to send in one go. */
export const slimBackupTooBig = (backup: WijnkelderBackup): boolean =>
  utf8Bytes(JSON.stringify(backup)) > MAX_SLIM_BACKUP_BYTES;

// ---- Little readers: tolerant of what an old, hand-edited file may contain ------------------------------

/** What no eye sees and the database refuses, and with it the whole file: a null character and half an emoji. */
const HIDDEN = /[\0\p{Cs}]/gu;
const text = (v: unknown): string =>
  typeof v === "string" ? v.replace(HIDDEN, "").trim() : typeof v === "number" ? String(v) : "";
const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const isoDay = (v: unknown): string | null => {
  const s = text(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${day}T00:00:00Z`);
  // Only a day that exists: JavaScript reads 30 February as 2 March and knows a year 0, and the database refuses both,
  // and with them the whole file.
  if (Number.isNaN(d.getTime()) || m[1] === "0000") return null;
  return d.toISOString().startsWith(day) ? day : null;
};
/** The day of a moment the old app kept as milliseconds, or null when it is not one (a file changed by hand). */
const dayOfMoment = (v: unknown): string | null => {
  const at = new Date(num(v) ?? 0);
  return Number.isNaN(at.getTime()) ? null : isoDay(at.toISOString());
};

const TYPE_BY_COLOUR: Record<string, WineType> = {
  rood: "red",
  red: "red",
  wit: "white",
  white: "white",
  rose: "rose",
  rosé: "rose",
  mousserend: "sparkling",
  sparkling: "sparkling",
  zoet: "dessert",
  dessert: "dessert",
  versterkt: "fortified",
  fortified: "fortified",
  oranje: "orange",
  orange: "orange",
};

/** Countries by the names people typed, Dutch or English, without accents. */
const COUNTRY_BY_NAME: Record<string, string> = {
  frankrijk: "FR",
  france: "FR",
  italie: "IT",
  italy: "IT",
  spanje: "ES",
  spain: "ES",
  portugal: "PT",
  duitsland: "DE",
  germany: "DE",
  oostenrijk: "AT",
  austria: "AT",
  zwitserland: "CH",
  switzerland: "CH",
  "verenigde staten": "US",
  "verenigde staten van amerika": "US",
  vs: "US",
  usa: "US",
  amerika: "US",
  "united states": "US",
  californie: "US",
  argentinie: "AR",
  argentina: "AR",
  chili: "CL",
  chile: "CL",
  australie: "AU",
  australia: "AU",
  "nieuw zeeland": "NZ",
  "new zealand": "NZ",
  "zuid afrika": "ZA",
  "south africa": "ZA",
  griekenland: "GR",
  greece: "GR",
  hongarije: "HU",
  hungary: "HU",
  slovenie: "SI",
  slovenia: "SI",
  kroatie: "HR",
  croatia: "HR",
  roemenie: "RO",
  romania: "RO",
  georgie: "GE",
  georgia: "GE",
  libanon: "LB",
  lebanon: "LB",
  uruguay: "UY",
  brazilie: "BR",
  brazil: "BR",
  canada: "CA",
  bulgarije: "BG",
  bulgaria: "BG",
  tsjechie: "CZ",
  "czech republic": "CZ",
  slowakije: "SK",
  slovakia: "SK",
  israel: "IL",
  turkije: "TR",
  turkey: "TR",
  moldavie: "MD",
  moldova: "MD",
  china: "CN",
  japan: "JP",
  engeland: "GB",
  "verenigd koninkrijk": "GB",
  "united kingdom": "GB",
  uk: "GB",
  england: "GB",
  nederland: "NL",
  netherlands: "NL",
  belgie: "BE",
  belgium: "BE",
  luxemburg: "LU",
  luxembourg: "LU",
  mexico: "MX",
  peru: "PE",
};

/** Bottle sizes by their old names, in millilitres. */
const FORMAT_ML: Record<string, number> = {
  fles: 750,
  standaard: 750,
  standard: 750,
  bottle: 750,
  halve: 375,
  "halve fles": 375,
  half: 375,
  kwart: 187,
  split: 187,
  piccolo: 200, // the old app's own "Piccolo (0,20 l)"
  liter: 1000,
  magnum: 1500,
  "dubbele magnum": 3000,
  jeroboam: 3000,
  rehoboam: 4500,
  imperial: 6000,
  methusalem: 6000,
  salmanazar: 9000,
  bag: 3000, // its "Bag-in-box (3,0 l)"
};

// What CELLR keeps at most (the database's own limits).
const MAX_NOTE = 2000;
const MAX_WISH_NOTE = 500;
const MAX_SHOP = 120;
const MAX_PRODUCER = 120;
const MAX_NAME = 160;
const MAX_REGION = 120;
const MAX_APPELLATION = 160;

/** Less room than this is not worth a shortened line in a note. */
const SHORTEST_LINE = 40;

/** The languages a note can be written in: the person's own, since these words are kept as text. */
export const IMPORT_LANGUAGES = ["en", "nl"] as const;
export type ImportLanguage = (typeof IMPORT_LANGUAGES)[number];
const WORDS = {
  en: {
    nose: "Nose",
    palate: "Palate",
    grapes: "Grapes",
    occasion: "Occasion",
    drink: "My drinking window",
    from: "from",
    until: "until",
    place: "Kept in",
    rack: "rack",
    row: "row",
    spot: "spot",
    worth: "My value",
    shop: "Where to buy",
    price: "Guide price",
    again: "Buy again",
    yes: "yes",
    no: "no",
  },
  nl: {
    nose: "Geur",
    palate: "Smaak",
    grapes: "Druiven",
    occasion: "Gelegenheid",
    drink: "Mijn drinkvenster",
    from: "vanaf",
    until: "tot en met",
    place: "Ligt in",
    rack: "rek",
    row: "rij",
    spot: "vak",
    worth: "Mijn waarde",
    shop: "Waar te koop",
    price: "Richtprijs",
    again: "Opnieuw kopen",
    yes: "ja",
    no: "nee",
  },
} as const satisfies Record<ImportLanguage, Record<string, string>>;

const MAX_UNIT = 30; // the biggest rack the app draws, either way
const MAX_PER_WINE = 200;
const FLOOR_YEAR = 1800;
const CEILING_YEAR = 2100;

// ---- The plan ---------------------------------------------------------------------------------------------

export type ScoreScale = 5 | 10 | 100;

export interface PlannedUnit {
  key: string;
  label: string;
  kind: StorageKind;
  rows: number;
  cols: number;
}
export interface PlannedWine {
  key: string;
  producer: string;
  name: string;
  type: WineType;
  countryCode: string | null;
  region: string | null;
  appellation: string | null;
  favorite: boolean;
}
export interface PlannedBottle {
  key: string;
  wineKey: string;
  year: number | null;
  status: "in_cellar" | "opened";
  formatMl: number;
  priceCents: number | null;
  /** The currency of the price when the old app counted in another one than the household; null = the household's. */
  currency: string | null;
  purchasedAt: string | null;
  purchasedFrom: string | null;
  notes: string | null;
  unitKey: string | null;
  row: number | null;
  col: number | null;
  /** ISO timestamp, for opened bottles. */
  openedAt: string | null;
}
export interface PlannedTasting {
  wineKey: string;
  year: number | null;
  /** The opened bottle it is about, when it could be told. */
  bottleKey: string | null;
  /** 1..10, a tenth of a star in steps of 0.2 (`ScoreSchema`). */
  score: number | null;
  note: string | null;
  tastedAt: string;
}

/** A wine for the wishlist: one per wine and vintage (null = any vintage). */
export interface PlannedWish {
  wineKey: string;
  year: number | null;
  note: string | null;
  maxPriceCents: number | null;
}
/** What the person said a bottle of a vintage is worth now, in the household's currency. */
export interface PlannedValue {
  wineKey: string;
  year: number | null;
  cents: number;
}

export const IMPORT_WARNINGS = [
  "country-unknown",
  "year-invalid",
  "producer-missing",
  "type-unknown",
  "price-invalid",
  "date-invalid",
  "format-unknown",
  "quantity-capped",
  "rack-too-big",
  "spot-taken",
  "currency-differs",
  "currency-unknown",
  "value-differs",
  "text-cut",
] as const;
export type ImportWarning = (typeof IMPORT_WARNINGS)[number];

/** What could not be used at all, and why. `not-yet`: this server's database cannot keep them (`withoutExtras`). */
type Skipped =
  | { what: "bottle" | "note" | "history"; reason: "no-name" | "unknown-bottle" | "no-content" }
  | { what: "wish"; reason: "no-name" | "not-yet" }
  | { what: "value"; reason: "not-yet" };
type CodeOf<S> = S extends { what: infer W extends string; reason: infer R extends string }
  ? `${W}-${R}`
  : never;
export type SkippedCode = CodeOf<Skipped>;
/** Under this name the clients keep the sentence that says it. */
export const skippedCode = ({ what, reason }: Skipped): SkippedCode =>
  `${what}-${reason}` as SkippedCode;

export interface ImportReport {
  scoreScale: ScoreScale | null;
  counts: {
    wines: number;
    bottlesInCellar: number;
    bottlesOpened: number;
    units: number;
    tastings: number;
    favorites: number;
    unplaced: number;
    /** Wines for the wishlist, and own values. Left out by a server from before these came over. */
    wishes?: number;
    values?: number;
  };
  /** What was understood only partly, with how often and one example. */
  warnings: Array<{ code: ImportWarning; count: number; example: string }>;
  skipped: Array<Skipped & { example: string }>;
}

export interface ImportPlan {
  units: PlannedUnit[];
  wines: PlannedWine[];
  bottles: PlannedBottle[];
  tastings: PlannedTasting[];
  wishes: PlannedWish[];
  values: PlannedValue[];
  report: ImportReport;
}

export const ImportRequestSchema = z.object({
  backup: BackupSchema,
  /** true = only work out and report what would happen; nothing is written. */
  dryRun: z.boolean().default(true),
  /** Which scale old scores were on; detected from the file when left out. */
  scoreScale: z.union([z.literal(5), z.literal(10), z.literal(100)]).optional(),
  /**
   * This very import, made up by the client for one confirm and sent again unchanged when no answer came: whatever
   * happened to the first one, it is in once. Left out, the server makes one: only the file is recognised then.
   */
  idempotencyKey: z.uuid().optional(),
  /**
   * "Yes, once more": the key of the earlier import of this same file that the person was shown (`once.earlier`). An
   * import that is newer than that one is shown first.
   */
  again: z.uuid().optional(),
  /** What the lines this import adds to notes are written in. */
  language: z.enum(IMPORT_LANGUAGES).optional(),
});
export type ImportRequest = z.infer<typeof ImportRequestSchema>;

/** How much an import brought in. */
export interface ImportCounts {
  units: number;
  wines: number;
  /** Bottles that now stand in the cellar. */
  bottles: number;
  /** Bottles that were already opened. */
  opened: number;
  tastings: number;
  favorites: number;
  /** Wines that are new on the wishlist, and own values where there was none. Left out by an older server. */
  wishes?: number;
  values?: number;
}

/** An import of a file into this household, as a member may know it. */
export interface EarlierImport {
  key: string;
  /** ISO timestamp. */
  at: string;
  /** Whether it was the person who asks; never who else it was. */
  mine: boolean;
  counts: ImportCounts;
}

/** What an import did (or, for a dry run, would do). */
export interface ImportOutcome {
  committed: boolean;
  report: ImportReport;
  /** What was written; null for a dry run. */
  written:
    | (ImportCounts & {
        /** Ratings are switched off until the database step has been run; the rest still went in. */
        tastingsSkipped: boolean;
      })
    | null;
  /**
   * There when the server recognises a repeated import (migration 0091); without it every import adds everything again.
   * `earlier`: the newest import of this same file into this household before this one. `replayed`: this answers a
   * request that had already gone through; nothing was added now.
   */
  once?: { earlier: EarlierImport | null; replayed: boolean };
  /**
   * How many wines of the shared catalogue came in as the household's own copy, because a year of them could not be
   * added to the catalogue (refused, or over the most one import adds). Only in the answer to the request that wrote
   * them: a dry run looks no wine up, and it is not kept with the import, so a repeat does not have it.
   */
  ownCopies?: number;
}

/** What became of an import, by its key. */
export interface ImportStatus {
  /**
   * `done`: it is in. `running`: an import into this household is being written now, maybe this one. `unknown`: it is
   * not in; sending it again with the same key is safe. `unavailable`: this server does not keep them.
   */
  state: "done" | "running" | "unknown" | "unavailable";
  import: EarlierImport | null;
}

/** Answers a real import of a file that was brought over before, when the person was not shown that one. */
export const IMPORTED_BEFORE =
  "This file was brought over into this cellar before. Look at that first, then choose.";

/**
 * What the scores in a file were out of. The old app kept them out of 100 and its stars gave only 20, 40, 60, 80 or 100
 * (`koppelSterren` in its onderdelen.js), so a backup it made is always told right. The other two are for a
 * file that was changed or made by hand; there it is a guess, which the review shows and the person can change.
 */
export function detectScoreScale(scores: readonly number[]): ScoreScale | null {
  const positive = scores.filter((s) => s > 0);
  if (positive.length === 0) return null;
  const max = Math.max(...positive);
  return max <= 5 ? 5 : max <= 10 ? 10 : 100;
}

/**
 * An old score as a CELLR score (1..10, stars = score / 2), to a tenth of a star as a rating given here
 * (`ScoreSchema`): 84 out of 100 is 4.2 stars, 8.4.
 */
export function toScore(score: number | null, scale: ScoreScale | null): number | null {
  if (score === null || score <= 0 || scale === null) return null;
  const tenths = Math.round((score * 50) / scale); // of a star
  return Math.min(10, Math.max(1, tenths / 5));
}

interface WineFacts {
  name: string;
  producer: string;
  type: WineType;
  countryCode: string | null;
  region: string | null;
  appellation: string | null;
  year: number | null;
}

export interface PlanOptions {
  /** Which scale old scores were on; detected from the file when left out. */
  scoreScale?: ScoreScale | undefined;
  /** The household's currency; left out, no amount is compared with the old app's currency. */
  currency?: string | undefined;
  /** English when left out. */
  language?: ImportLanguage | undefined;
}

/** The first `max` characters, without half an emoji at the end. */
export const firstPart = (value: string, max: number): string =>
  value.length <= max ? value : value.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");

/**
 * A name that fits. One that had to be shortened ends in a short mark made from the whole name, so two that begin the
 * same stay two, and a name is shortened the same way in every file, whatever else is in it and in whatever order.
 */
const nameThatFits = (whole: string, max: number): string => {
  if (whole.length <= max) return whole;
  const mark = ` (${nameMark(whole)})`;
  return `${firstPart(whole, max - mark.length)}${mark}`;
};

/** Five characters that stand for a whole name (FNV-1a), the same for one name in two spellings. */
function nameMark(whole: string): string {
  let hash = 0x811c9dc5;
  for (const c of normalizeText(whole)) hash = Math.imul(hash ^ c.codePointAt(0)!, 0x01000193);
  return (hash >>> 0).toString(36).padStart(7, "0").slice(-5);
}

// ---- What one import takes ----------------------------------------------------------------------------------

/**
 * The most one import brings in, each far above a real cellar (the screens are built for a few thousand bottles).
 * What a file holds is counted, not its size: a small file can ask for a great many wines without a single bottle.
 */
export const IMPORT_LIMITS = {
  bottles: 5000,
  /** Lines in the file's own bottle list, those with a count of 0 included. */
  entries: 5000,
  tastings: 10_000,
  wines: 2500,
  /** A wine in one year: each is looked up or made by itself. */
  vintages: 5000,
  units: 200,
  wishes: 2500,
  values: 5000,
} as const;
export type ImportLimit = keyof typeof IMPORT_LIMITS;
export interface OverLimit {
  what: ImportLimit;
  count: number;
  limit: number;
}

const overLimit = (counts: Partial<Record<ImportLimit, number>>): OverLimit | null => {
  for (const [what, count] of Object.entries(counts) as Array<[ImportLimit, number]>)
    if (count > IMPORT_LIMITS[what]) return { what, count, limit: IMPORT_LIMITS[what] };
  return null;
};

/** The old app's count of a line, as the bottles it becomes. */
const bottlesOf = (r: Record<string, unknown>, least: 0 | 1): number =>
  Math.min(MAX_PER_WINE, Math.max(least, Math.floor(num(r.aantal) ?? 1)));

/** Whether a file holds more than one import takes, told before it is worked out at all. */
export const backupOverLimit = (backup: WijnkelderBackup): OverLimit | null =>
  overLimit({
    entries: backup.flessen.length,
    bottles:
      backup.flessen.reduce((sum, f) => sum + bottlesOf(f, 0), 0) +
      backup.historie.reduce(
        (sum, h) => sum + (text(h.type) === "gedronken" ? bottlesOf(h, 1) : 0),
        0,
      ),
    tastings: backup.notities.length,
    wishes: backup.wenslijst?.length ?? 0,
  });

/**
 * Whether there is anything to know a file by (`wijnkelderFileText`): one with only a wishlist looks like every other
 * such file. It needs no question either: a wish that is there already stays as it is.
 */
export const knownByItsFile = (backup: WijnkelderBackup): boolean =>
  backup.flessen.length + backup.notities.length + backup.historie.length > 0;

/** Whether a plan would write more than one import takes, told before anything is written. */
export const planOverLimit = (plan: ImportPlan): OverLimit | null =>
  overLimit({
    bottles: plan.bottles.length,
    tastings: plan.tastings.length,
    wines: plan.wines.length,
    vintages: new Set(
      [...plan.bottles, ...plan.tastings].map((of) => `${of.wineKey}|${of.year ?? ""}`),
    ).size,
    units: plan.units.length,
    wishes: plan.wishes.length,
    values: plan.values.length,
  });

export function planWijnkelderImport(
  backup: WijnkelderBackup,
  options: PlanOptions = {},
): ImportPlan {
  const warnings = new Map<ImportWarning, { count: number; example: string }>();
  const warn = (code: ImportWarning, example: string) => {
    const known = warnings.get(code);
    if (known) known.count += 1;
    else warnings.set(code, { count: 1, example });
  };
  const skipped: ImportReport["skipped"] = [];
  const skip = (what: Skipped["what"], reason: Skipped["reason"], example: string) => {
    if (!skipped.some((s) => s.what === what && s.reason === reason))
      skipped.push({ what, reason, example } as ImportReport["skipped"][number]);
  };

  const words = WORDS[options.language ?? "en"];
  const line = (label: string, value: string) => (value === "" ? "" : `${label}: ${value}`);
  /** Text that fits; when it did not, that is said, with whose it was. */
  const cut = new Set<string>();
  const sayCut = (whose: string) => {
    if (cut.has(whose)) return;
    cut.add(whose);
    warn("text-cut", whose);
  };
  const fitted = (value: string, max: number, whose: string): string | null => {
    if (value.length > max) sayCut(whose);
    return firstPart(value, max) || null;
  };
  /**
   * The person's own words, whole as far as CELLR keeps them, and our lines in the room that is left: the short ones
   * first, so that one long line does not push out the others, and what does not fit is shortened or left out.
   */
  const noteOf = (own: string, lines: string[], max: number, whose: string): string | null => {
    const theirs = fitted(own, max, whose) ?? "";
    let room = max - theirs.length;
    const added = lines.filter(Boolean).map((whole, at) => ({ whole, at, part: "" }));
    let first = theirs === "";
    for (const each of [...added].sort((a, b) => a.whole.length - b.whole.length || a.at - b.at)) {
      const free = room - (first ? 0 : 1);
      if (each.whole.length <= free) each.part = each.whole;
      else {
        sayCut(whose);
        if (free >= SHORTEST_LINE) each.part = `${firstPart(each.whole, free - 1)}…`;
      }
      if (each.part === "") continue;
      room = free - each.part.length;
      first = false;
    }
    return [theirs, ...added.map((l) => l.part)].filter(Boolean).join("\n") || null;
  };
  const grapesOf = (r: Record<string, unknown>): string =>
    line(
      words.grapes,
      Array.isArray(r.druiven) ? r.druiven.map(text).filter(Boolean).join(", ") : text(r.druiven),
    );

  // Amounts are never converted, and never called something they are not.
  // The old app always writes one of EUR, GBP, USD and CHF; a file made or changed by hand may say something else.
  const oldCurrency = /^[A-Z]{3}$/.exec(
    text(asRecord(backup.instellingen).valuta).toUpperCase(),
  )?.[0];
  const foreign =
    options.currency && oldCurrency && oldCurrency !== options.currency ? oldCurrency : null;
  const amountOf = (v: unknown, most: number, whose: string): number | null => {
    const amount = num(v);
    if (amount === null) return null;
    if (amount < 0 || amount > most) {
      warn("price-invalid", `${whose}: ${String(v)}`);
      return null;
    }
    const cents = Math.round(amount * 100);
    if (foreign && cents > 0) warn("currency-differs", foreign);
    if (options.currency && !oldCurrency && cents > 0) warn("currency-unknown", options.currency);
    return cents;
  };

  // Scores from everywhere in the file decide the scale (unless it was given).
  const allScores = [
    ...backup.flessen.map((f) => num(f.score)),
    ...backup.notities.map((n) => num(n.score)),
    ...backup.historie.map((h) => num(h.score)),
  ].filter((s): s is number => s !== null);
  const scale = options.scoreScale ?? detectScoreScale(allScores);

  /** Facts about a wine, from a bottle record or from the snapshot an old note or history entry kept. */
  const factsOf = (r: Record<string, unknown>, label: string): WineFacts | null => {
    const whole = text(r.naam);
    if (whole === "") return null;
    const maker = text(r.producent);
    const producer = nameThatFits(maker || "Unknown producer", MAX_PRODUCER);
    const name = nameThatFits(whole, MAX_NAME);
    fitted(whole, MAX_NAME, name); // only to say that they were shortened
    fitted(maker, MAX_PRODUCER, name);
    if (maker === "") warn("producer-missing", name);
    const colour = normalizeText(text(r.kleur));
    const type = TYPE_BY_COLOUR[colour] ?? TYPE_BY_COLOUR[text(r.kleur).toLowerCase()];
    if (!type) warn("type-unknown", `${label}: “${text(r.kleur) || "(empty)"}”`);
    const countryText = normalizeText(text(r.land));
    const countryCode = countryText === "" ? null : (COUNTRY_BY_NAME[countryText] ?? null);
    if (countryText !== "" && countryCode === null) warn("country-unknown", text(r.land));
    const yearRaw = num(r.jaargang);
    let year: number | null = null;
    if (yearRaw !== null) {
      if (Number.isInteger(yearRaw) && yearRaw >= FLOOR_YEAR && yearRaw <= CEILING_YEAR)
        year = yearRaw;
      else warn("year-invalid", `${name}: ${String(r.jaargang)}`);
    }
    return {
      name,
      producer,
      type: type ?? "red",
      countryCode,
      region: fitted(text(r.regio), MAX_REGION, name),
      appellation: fitted(text(r.appellatie), MAX_APPELLATION, name),
      year,
    };
  };

  const wines = new Map<string, PlannedWine>();
  const wineFor = (f: WineFacts, favorite = false): PlannedWine => {
    const key = normalizeText(`${f.producer}|${f.name}|${f.type}`);
    const known = wines.get(key);
    if (known) {
      known.favorite ||= favorite;
      return known;
    }
    const wine: PlannedWine = {
      key,
      producer: f.producer,
      name: f.name,
      type: f.type,
      countryCode: f.countryCode,
      region: f.region,
      appellation: f.appellation,
      favorite,
    };
    wines.set(key, wine);
    return wine;
  };

  // ---- Racks: one unit per (cellar, rack), as big as the spots in use ------------------------------------
  const rackOf = (f: Record<string, unknown>) => {
    const place = (f.locatie && typeof f.locatie === "object" ? f.locatie : {}) as Record<
      string,
      unknown
    >;
    return {
      cellar: text(place.kelder),
      rack: text(place.rek),
      row: num(place.rij),
      col: num(place.vak),
    };
  };
  const rackKeys = new Set<string>();
  const rackSizes = new Map<string, { rows: number; cols: number; count: number }>();
  for (const f of backup.flessen) {
    const p = rackOf(f);
    if (p.row === null || p.col === null || p.row < 1 || p.col < 1 || text(f.naam) === "") continue;
    const key = `${p.cellar}|${p.rack}`;
    rackKeys.add(key);
    const size = rackSizes.get(key) ?? { rows: 1, cols: 1, count: 0 };
    size.rows = Math.max(size.rows, Math.floor(p.row));
    size.cols = Math.max(size.cols, Math.floor(p.col));
    // Every bottle of a count needs a spot of its own, so the rack must be big enough for all of them.
    size.count += bottlesOf(f, 0);
    rackSizes.set(key, size);
  }
  for (const size of rackSizes.values()) {
    if (size.rows * size.cols >= size.count) continue;
    size.cols = Math.min(MAX_UNIT, Math.max(size.cols, Math.ceil(size.count / size.rows)));
    if (size.rows * size.cols < size.count)
      size.rows = Math.min(MAX_UNIT, Math.ceil(size.count / size.cols));
  }
  const labels = new Map<string, string>();
  const used = new Set<string>();
  const cellars = new Set([...rackKeys].map((k) => k.split("|")[0]));
  for (const key of [...rackKeys].sort()) {
    const [cellar, rack] = key.split("|") as [string, string];
    let label =
      rackKeys.size === 1 && !rack
        ? cellar || "Rack"
        : rack
          ? [cellars.size > 1 ? cellar : "", `Rack ${rack}`].filter(Boolean).join(" · ")
          : cellar || "Rack";
    for (let n = 2; used.has(label); n++) label = `${label} (${n})`;
    used.add(label.toLowerCase());
    used.add(label);
    labels.set(key, label);
  }
  const units: PlannedUnit[] = [...rackKeys].sort().map((key) => {
    const size = rackSizes.get(key)!;
    if (size.rows > MAX_UNIT || size.cols > MAX_UNIT) warn("rack-too-big", labels.get(key)!);
    return {
      key,
      label: labels.get(key)!,
      kind: "rack",
      rows: Math.min(MAX_UNIT, size.rows),
      cols: Math.min(MAX_UNIT, size.cols),
    };
  });
  const unitByKey = new Map(units.map((u) => [u.key, u]));
  const taken = new Map<string, Array<{ row: number; col: number }>>(units.map((u) => [u.key, []]));

  /** "Cellar, rack 3, row 2": only when it says more than the cellar's name the old app filled in by itself. */
  const placeOf = ({ cellar, rack, row, col }: ReturnType<typeof rackOf>): string => {
    if (rack === "" && row === null && col === null && normalizeText(cellar) === "kelder")
      return "";
    const parts = [
      cellar,
      /^(rek|rack)\b/i.test(rack) ? rack : rack && `${words.rack} ${rack}`,
      row === null ? "" : `${words.row} ${row}`,
      col === null ? "" : `${words.spot} ${col}`,
    ];
    return line(words.place, parts.filter(Boolean).join(", "));
  };
  const windowOf = (f: Record<string, unknown>): string => {
    const [from, until] = [num(f.drinkVanaf), num(f.drinkTot)];
    if (from !== null && until !== null) return line(words.drink, `${from}–${until}`);
    if (from !== null) return line(words.drink, `${words.from} ${from}`);
    return line(words.drink, until === null ? "" : `${words.until} ${until}`);
  };

  // ---- The old app's own list: one line per wine, vintage, size and place ----------------------------------
  const idToWine = new Map<string, { wine: PlannedWine; year: number | null }>();
  /** What each line of a vintage says one of its bottles is worth; null when it says nothing. */
  const worths = new Map<
    string,
    { wine: PlannedWine; year: number | null; said: Set<number | null> }
  >();
  const vintageOf = (wine: PlannedWine, year: number | null) => `${wine.key}|${year ?? ""}`;
  const entries: Array<{
    f: Record<string, unknown>;
    facts: WineFacts;
    wine: PlannedWine;
    quantity: number;
    worth: number | null;
  }> = [];
  for (const f of backup.flessen) {
    const label = text(f.naam) || "(no name)";
    const facts = factsOf(f, label);
    if (!facts) {
      skip("bottle", "no-name", label);
      continue;
    }
    const wine = wineFor(facts, f.favoriet === true);
    if (typeof f.id === "string") idToWine.set(text(f.id), { wine, year: facts.year });

    let quantity = Math.max(0, Math.floor(num(f.aantal) ?? 1));
    if (quantity > MAX_PER_WINE) {
      warn("quantity-capped", `${facts.name}: ${quantity}`);
      quantity = MAX_PER_WINE;
    }
    if (quantity === 0) continue;
    // Per bottle, as here ("Huidige waarde per fles"). The old app counts an own value of 0 as none.
    const worth = amountOf(f.huidigeWaarde, MAX_PRICE_CENTS / 100, facts.name) || null;
    entries.push({ f, facts, wine, quantity, worth });
    const key = vintageOf(wine, facts.year);
    const vintage = worths.get(key) ?? { wine, year: facts.year, said: new Set() };
    vintage.said.add(worth);
    worths.set(key, vintage);
  }

  // CELLR keeps one own value per vintage, for every bottle of it. So one is only taken when all of them had it; else
  // each value stays with its own bottles, in their note.
  const values = new Map<string, PlannedValue>();
  for (const [key, { wine, year, said }] of foreign ? [] : worths) {
    const [cents] = said;
    if (said.size > 1) warn("value-differs", [wine.name, year].filter(Boolean).join(" "));
    else if (cents) values.set(key, { wineKey: wine.key, year, cents });
  }
  const inWords = (cents: number) =>
    [foreign ?? options.currency ?? oldCurrency, (cents / 100).toFixed(2)]
      .filter(Boolean)
      .join(" ");

  // ---- Bottles in the cellar: one per unit of the old count ------------------------------------------------
  const bottles: PlannedBottle[] = [];
  let serial = 0;
  for (const { f, facts, wine, quantity, worth } of entries) {
    const formatText = normalizeText(text(f.formaat));
    const formatMl = formatText === "" ? 750 : (FORMAT_ML[formatText] ?? 750);
    if (formatText !== "" && !(formatText in FORMAT_ML)) warn("format-unknown", text(f.formaat));

    const priceCents = amountOf(f.aankoopPrijs, 1_000_000, facts.name);
    const purchasedFrom = fitted(text(f.leverancier), MAX_SHOP, facts.name);
    const lines = [
      grapesOf(f),
      windowOf(f),
      worth && !values.has(vintageOf(wine, facts.year)) ? line(words.worth, inWords(worth)) : "",
    ];
    const own = text(f.notitie);
    const placed = noteOf(own, lines, MAX_NOTE, facts.name);
    const purchasedAt = isoDay(f.aankoopDatum);
    if (text(f.aankoopDatum) !== "" && purchasedAt === null)
      warn("date-invalid", `${facts.name}: ${text(f.aankoopDatum)}`);

    const place = rackOf(f);
    const unit = unitByKey.get(`${place.cellar}|${place.rack}`);
    const wanted =
      unit && place.row !== null && place.col !== null && place.row >= 1 && place.col >= 1
        ? { row: Math.floor(place.row), col: Math.floor(place.col) }
        : null;

    // Where it was, in words, for the bottles that get no spot of their own.
    const kept = placeOf(place);

    for (let i = 0; i < quantity; i++) {
      let spot: { unitKey: string; row: number; col: number } | null = null;
      // Without an exact spot in the old app it gets none here either: its rack goes in the note, never a made-up spot.
      if (unit && wanted) {
        const occupied = taken.get(unit.key)!;
        const free = (r: number, c: number) =>
          r <= unit.rows && c <= unit.cols && !occupied.some((o) => o.row === r && o.col === c);
        if (i === 0 && free(wanted.row, wanted.col)) spot = { unitKey: unit.key, ...wanted };
        else {
          if (i === 0)
            warn("spot-taken", `${facts.name}: ${unit.label} ${wanted.row}/${wanted.col}`);
          const [next] = nextFreeSlots({ rows: unit.rows, cols: unit.cols }, occupied, 1);
          if (next) spot = { unitKey: unit.key, row: next.row, col: next.col };
        }
        if (spot) occupied.push({ row: spot.row, col: spot.col });
      }
      bottles.push({
        key: `b${++serial}`,
        wineKey: wine.key,
        year: facts.year,
        status: "in_cellar",
        formatMl,
        priceCents,
        currency: priceCents === null ? null : foreign,
        purchasedAt,
        purchasedFrom,
        notes: spot || !kept ? placed : noteOf(own, [...lines, kept], MAX_NOTE, facts.name),
        unitKey: spot?.unitKey ?? null,
        row: spot?.row ?? null,
        col: spot?.col ?? null,
        openedAt: null,
      });
    }
  }

  // ---- What was opened: the history, one bottle per glass of the old count ----------------------------------
  const openedByEntry = new Map<string, PlannedBottle[]>(); // `${flesId}|${day}` → the bottles opened then
  for (const h of backup.historie) {
    if (text(h.type) !== "gedronken") continue;
    const snapshot = (
      h.momentopname && typeof h.momentopname === "object" ? h.momentopname : {}
    ) as Record<string, unknown>;
    const id = text(h.flesId);
    const known = idToWine.get(id);
    const facts = known ? null : factsOf(snapshot, "history");
    if (!known && !facts) {
      skip("history", "unknown-bottle", text(snapshot.naam) || id || "(unknown)");
      continue;
    }
    const wine = known?.wine ?? wineFor(facts!);
    const year = known ? known.year : facts!.year;
    // A bottle that is only known from the history can still be the subject of a tasting note.
    if (!known && id) idToWine.set(id, { wine, year });
    const day = isoDay(h.datum);
    if (text(h.datum) !== "" && day === null)
      warn("date-invalid", `${wine.name}: ${text(h.datum)}`);
    const count = bottlesOf(h, 1);
    const paid = num(snapshot.aankoopPrijs);
    const priceCents =
      paid !== null && paid >= 0 && paid <= 1_000_000
        ? amountOf(snapshot.aankoopPrijs, 1_000_000, wine.name)
        : null;
    // the occasion is the person's own words, so it goes before our line
    const occasion = line(words.occasion, text(h.gelegenheid));
    const notes = noteOf(occasion, [grapesOf(snapshot)], MAX_NOTE, wine.name);
    const opened: PlannedBottle[] = [];
    for (let i = 0; i < count; i++) {
      opened.push({
        key: `b${++serial}`,
        wineKey: wine.key,
        year,
        status: "opened",
        formatMl: 750,
        priceCents,
        currency: priceCents === null ? null : foreign,
        purchasedAt: null,
        purchasedFrom: null,
        notes,
        unitKey: null,
        row: null,
        col: null,
        openedAt: day ? `${day}T12:00:00.000Z` : null,
      });
    }
    bottles.push(...opened);
    openedByEntry.set(`${id}|${day ?? ""}`, [
      ...(openedByEntry.get(`${id}|${day ?? ""}`) ?? []),
      ...opened,
    ]);
  }

  // ---- Tasting notes, and scores given straight on a bottle -------------------------------------------------
  const tastings: PlannedTasting[] = [];
  const linked = new Set<string>();
  // Stars and words given while opening a bottle were kept twice: in the history and as a note. The history's are only
  // needed when that note was thrown away later; the old app went on showing them. Each note of a bottle and day stands
  // for one opening of it that day: the one that says the same, else the one with the same stars, else, whatever it
  // says, one that is left: the old app could not change a note, so to correct it you threw it away and wrote another.
  // Without a bottle's id or a day that can be read nothing says that two belong together.
  const bottleAndDay = (r: Record<string, unknown>) => {
    const [id, day] = [text(r.flesId), isoDay(r.datum)];
    return id && day ? `${id}|${day}` : null;
  };
  const likeness: ((r: Record<string, unknown>) => string)[] = [
    (r) => JSON.stringify([num(r.score), text(r.tekst)]),
    (r) => String(num(r.score)),
    () => "",
  ];
  const rated = backup.historie.filter(
    (h) => text(h.type) === "gedronken" && (num(h.score) !== null || text(h.tekst) !== ""),
  );
  const notesOf = new Map<string, Record<string, unknown>[]>();
  for (const n of backup.notities) {
    const key = bottleAndDay(n);
    if (key) notesOf.set(key, [...(notesOf.get(key) ?? []), n]);
  }
  const covered = new Set<Record<string, unknown>>();
  for (const like of likeness)
    for (const h of rated) {
      const notes = covered.has(h) ? [] : (notesOf.get(bottleAndDay(h) ?? "") ?? []);
      const at = notes.findIndex((n) => like(n) === like(h));
      if (at < 0) continue;
      notes.splice(at, 1);
      covered.add(h);
    }
  const onlyInHistory = rated.filter((h) => !covered.has(h));
  for (const n of [...backup.notities, ...onlyInHistory]) {
    const snapshot = (
      n.momentopname && typeof n.momentopname === "object" ? n.momentopname : {}
    ) as Record<string, unknown>;
    const id = text(n.flesId);
    const known = idToWine.get(id);
    const facts = known ? null : factsOf(snapshot, "note");
    if (!known && !facts) {
      skip("note", "unknown-bottle", id || "(unknown)");
      continue;
    }
    const wine = known?.wine ?? wineFor(facts!);
    const year = known ? known.year : facts!.year;
    const score = toScore(num(n.score), scale);
    const own = [text(n.tekst), line(words.nose, text(n.geur)), line(words.palate, text(n.smaak))]
      .filter(Boolean)
      .join("\n");
    const again =
      typeof n.opnieuw === "boolean" ? line(words.again, n.opnieuw ? words.yes : words.no) : "";
    const note = noteOf(own, [again], MAX_NOTE, wine.name);
    if (score === null && note === null) {
      skip("note", "no-content", wine.name);
      continue;
    }
    const day = isoDay(n.datum);
    // Without a bottle's id only the day says that they belong together: then it has to be the same wine too. The
    // database refuses a tasting on a bottle of another wine, and with it the whole file.
    const candidates = openedByEntry.get(`${id}|${day ?? ""}`) ?? [];
    const bottleKey =
      candidates.find((b) => !linked.has(b.key) && b.wineKey === wine.key && b.year === year)
        ?.key ?? null;
    if (bottleKey) linked.add(bottleKey);
    tastings.push({
      wineKey: wine.key,
      year,
      bottleKey,
      score,
      note,
      tastedAt: `${day ?? "2000-01-01"}T12:00:00.000Z`,
    });
  }
  for (const f of backup.flessen) {
    const score = toScore(num(f.score), scale);
    const known = typeof f.id === "string" ? idToWine.get(text(f.id)) : undefined;
    if (score === null || !known) continue;
    tastings.push({
      wineKey: known.wine.key,
      year: known.year,
      bottleKey: null,
      score,
      note: null,
      tastedAt: `${isoDay(f.aangemaakt) ?? dayOfMoment(f.aangemaakt) ?? dayOfMoment(null)}T12:00:00.000Z`,
    });
  }

  // Wines that are only wished for are no wines "in the cellar" of the report.
  const winesHere = wines.size;

  // ---- The wishlist: one wish per wine and vintage ----------------------------------------------------------
  const wishes = new Map<string, PlannedWish & { own: string[]; lines: string[] }>();
  for (const w of backup.wenslijst ?? []) {
    const facts = factsOf(w, text(w.naam));
    if (!facts) {
      skip("wish", "no-name", text(w.producent) || "(no name)");
      continue;
    }
    const wine = wineFor(facts);
    const price = amountOf(w.prijs, MAX_PRICE_CENTS / 100, facts.name);
    const own = text(w.notitie);
    const lines = [
      line(words.shop, text(w.winkel)),
      price && foreign ? line(words.price, inWords(price)) : "",
    ];
    // The old app's guide price is what it should cost about; no price was typed as 0 there.
    const maxPriceCents = foreign ? null : price || null;
    const key = `${wine.key}|${facts.year ?? ""}`;
    // Twice on the old list: one wish, with what both said.
    const wish = wishes.get(key) ?? {
      ...{ wineKey: wine.key, year: facts.year, note: null, maxPriceCents: null },
      ...{ own: [], lines: [] },
    };
    wishes.set(key, wish);
    wish.maxPriceCents ??= maxPriceCents;
    if (own && !wish.own.includes(own)) wish.own.push(own);
    wish.lines.push(...lines.filter((l) => l && !wish.lines.includes(l)));
    wish.note = noteOf(wish.own.join("\n"), wish.lines, MAX_WISH_NOTE, facts.name);
  }

  const inCellar = bottles.filter((b) => b.status === "in_cellar");
  return {
    units,
    wines: [...wines.values()],
    bottles,
    tastings,
    wishes: [...wishes.values()].map(({ wineKey, year, note, maxPriceCents }) => ({
      wineKey,
      year,
      note,
      maxPriceCents,
    })),
    values: [...values.values()],
    report: {
      scoreScale: scale,
      counts: {
        wines: winesHere,
        bottlesInCellar: inCellar.length,
        bottlesOpened: bottles.length - inCellar.length,
        units: units.length,
        tastings: tastings.length,
        favorites: [...wines.values()].filter((w) => w.favorite).length,
        unplaced: inCellar.filter((b) => b.unitKey === null).length,
        wishes: wishes.size,
        values: values.size,
      },
      warnings: [...warnings.entries()].map(([code, v]) => ({ code, ...v })),
      skipped,
    },
  };
}

/**
 * The same plan for a server that cannot keep wishes and own values with an import yet (before migration 0091): they stay
 * behind, and the report says so.
 */
export function withoutExtras(plan: ImportPlan): ImportPlan {
  const { wishes, values, report } = plan;
  if (wishes.length + values.length === 0) return plan;
  const here = new Set([...plan.bottles, ...plan.tastings].map((x) => x.wineKey));
  const nameOf = (key: string) => plan.wines.find((w) => w.key === key)?.name ?? "";
  return {
    ...plan,
    wines: plan.wines.filter((w) => w.favorite || here.has(w.key)),
    wishes: [],
    values: [],
    report: {
      ...report,
      counts: { ...report.counts, wishes: 0, values: 0 },
      skipped: [
        ...report.skipped,
        ...wishes.slice(0, 1).map((w) => ({
          what: "wish" as const,
          reason: "not-yet" as const,
          example: nameOf(w.wineKey),
        })),
        ...values.slice(0, 1).map((v) => ({
          what: "value" as const,
          reason: "not-yet" as const,
          example: nameOf(v.wineKey),
        })),
      ],
    },
  };
}
