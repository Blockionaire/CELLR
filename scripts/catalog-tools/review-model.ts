/**
 * The review dataset: what a scenario is made of (docs/review-environment/REVIEW-DATASET.md).
 *
 * A scenario is one household of made-up wines for looking at the app on the staging project: an empty cellar, a
 * small one, a filled one. Everything here is plain data and pure functions; nothing reads a clock or a database.
 * Years and days are written RELATIVE to the moment of seeding (`age`, `window`, `daysAgo`), so a cellar seeded next
 * year is as old, and as ready to drink, as one seeded today.
 */
import { createHash } from "node:crypto";
import type {
  Descriptor,
  DrinkPhase,
  FlavorGroup,
  PairingKind,
  StorageKind,
  StorageStyle,
  StorageTemplateId,
  StorageZone,
  WineType,
} from "@cellr/domain";

// ---- The namespace ------------------------------------------------------------------------------------------------

/**
 * Every review household has an id of this shape, and nothing else in any database has: the app and the load seed
 * (seed-load.sql: bbbbbbbb, cccccccc, dddddddd) make other ids, and a random id cannot land here. Seeding, resetting
 * and removing only ever touch households with these ids, and what belongs to them.
 */
export const REVIEW_HOUSEHOLD_PREFIX = "eeeeeeee-0000-4000-8000-";
export const REVIEW_HOUSEHOLD_LIKE = `${REVIEW_HOUSEHOLD_PREFIX}%`;
export const isReviewHouseholdId = (id: string): boolean =>
  /^eeeeeeee-0000-4000-8000-0000000000[0-9a-f]{2}$/.test(id);

/** The household of scenario number `n` (1..255). */
export function reviewHouseholdId(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 255) throw new Error(`scenario number ${n}: 1..255`);
  return `${REVIEW_HOUSEHOLD_PREFIX}0000000000${n.toString(16).padStart(2, "0")}`;
}

/** Every review household's name starts with this, so it is recognisable in the app's household switcher. */
export const REVIEW_NAME_PREFIX = "Review · ";

/** What the stored profiles and valuations say made them. */
export const REVIEW_MODEL = "review-seed";

/**
 * The id of anything inside a review household: the same for the same parts, on every run and every database. So a
 * link to a wine of the review cellar still opens that wine after a reset. (Version nibble 5: never the shape of a
 * household id above.)
 */
export function reviewId(...parts: Array<string | number>): string {
  const h = createHash("sha256")
    .update(`cellr-review-seed/${parts.join("/")}`)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ---- What a scenario says -----------------------------------------------------------------------------------------

export interface ReviewPlace {
  /** Stable within the scenario; bottles name their place by it. */
  key: string;
  label: string;
  /** The piece of furniture (Smart Cellar), or null for a place from before templates: a kind and a grid only. */
  template: StorageTemplateId | null;
  /** Only for a place without a template; a template brings its own kind. */
  kind?: StorageKind;
  rows: number;
  cols: number;
  appearance?: StorageStyle;
  zones?: StorageZone[];
}

/** Bottles of one vintage that came in together. */
export interface ReviewLot {
  n: number;
  /** The place's key; left out: bottles without a place. */
  place?: string;
  /** The first spot (row, column), then onwards along the shelf; left out: the place's next free spots. */
  at?: readonly [number, number];
  priceEur?: number;
  /** When they were bought and added; left out: `DEFAULT_BOUGHT_DAYS_AGO`. */
  boughtDaysAgo?: number;
  from?: string;
  formatMl?: number;
  notes?: string;
  /** A present, and from whom. */
  gift?: string;
  /** The lot's first bottle is kept for an occasion (`inDays` from the seeding day; null: no date). */
  reserved?: { title: string; inDays: number | null };
}
export const DEFAULT_BOUGHT_DAYS_AGO = 200;

/** A bottle that left the cellar. `opened` bottles may carry what every reviewer "thought" of it. */
export interface ReviewGone {
  daysAgo: number;
  status?: "opened" | "gifted" | "removed";
  score?: number;
  note?: string;
  descriptors?: Descriptor[];
}

/** The words of a stored wine profile; whatever is left out comes from the wine type's defaults. */
export interface ReviewProfile {
  summary?: string;
  style?: string;
  grapes?: string[];
  tasting?: string;
  serving?: { minC: number; maxC: number } | null;
  decantMinutes?: number | null;
  abvPercent?: number | null;
  pairings?: string[];
  pairingKinds?: PairingKind[];
  aging?: string;
  structure?: {
    body: number | null;
    tannin: number | null;
    sweetness: number | null;
    acidity: number | null;
  } | null;
  flavors?: Array<{ group: FlavorGroup; notes: string[] }>;
  confidence?: "low" | "medium" | "high";
}

export interface ReviewVintage {
  /** Harvest, in years before the seeding year; null: non-vintage. */
  age: number | null;
  lots: ReviewLot[];
  gone?: ReviewGone[];
  /**
   * The drinking window, in years relative to the seeding year: [-3, 6] opened three years ago and closes in six.
   * A window makes a stored profile, which is what the app calls a RELIABLE window (not the table of styles).
   */
  window?: readonly [number, number];
  /** The phase this window gives, on the day of seeding and for the year after: checked by review-scenarios.test.ts. */
  phase?: Exclude<DrinkPhase, "unknown">;
  /** A stored profile's words. With `window` left out: a profile without a window. */
  profile?: ReviewProfile;
  /** What a bottle is estimated to be worth today (low, high); makes a short value history. */
  valueEur?: readonly [number, number];
}

export interface ReviewWine {
  key: string;
  producer: string;
  name: string;
  type: WineType;
  countryCode?: string | null;
  region?: string | null;
  appellation?: string | null;
  vintages: ReviewVintage[];
  /** A favourite of every reviewer. */
  favourite?: boolean;
  /** On the wishlist (`age` as in a vintage; left out: any vintage). */
  wish?: { age?: number; note?: string; maxPriceEur?: number };
}

export interface ReviewScenario {
  /** Decides the household's id: never reuse or renumber one that was seeded. */
  n: number;
  key: string;
  /** Shown in the app after `REVIEW_NAME_PREFIX`. */
  name: string;
  /** What this cellar is for, for the documentation and the check's report. */
  purpose: string;
  places: ReviewPlace[];
  wines: ReviewWine[];
}
