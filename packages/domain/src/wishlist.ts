import { z } from "zod";
import type { BottleArtRef } from "./bottle-library";
import { MAX_PRICE_CENTS, VintageYearSchema, type WineType } from "./cellar";
import type { ImageRef } from "./image";
import type { InsightOutput } from "./insights";
import type { Locale } from "./languages";
import type { TastingView } from "./tasting";

/**
 * THE WISHLIST: wines the household would like to buy, shared like the cellar. A wish is a wine (found or made
 * exactly as when adding a bottle), optionally one vintage of it, a note, and a price it should stay under.
 */

const NoteSchema = z
  .string()
  .trim()
  .max(500)
  .transform((v) => (v === "" ? null : v))
  .nullable();

export const AddWishSchema = z.object({
  wineId: z.uuid(),
  /** null = any vintage. */
  year: VintageYearSchema.default(null),
  note: NoteSchema.default(null),
  /** The most it should cost, per bottle, in the household's currency. */
  maxPriceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).nullable().default(null),
});
export type AddWish = z.infer<typeof AddWishSchema>;

export const UpdateWishSchema = z
  .object({
    year: VintageYearSchema,
    note: NoteSchema,
    maxPriceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type UpdateWish = z.infer<typeof UpdateWishSchema>;

export interface WishlistItem {
  id: string;
  wineId: string;
  producer: string;
  wineName: string;
  type: WineType;
  region: string | null;
  countryCode: string | null;
  /** The wine's grapes, the largest share first. Absent from an older server. */
  grapes?: string[];
  year: number | null;
  note: string | null;
  maxPriceCents: number | null;
  /** Bottles of this wine (any vintage) already in the cellar: a reminder before buying a fourth. */
  inCellar: number;
  addedAt: string;
  /**
   * Who put it on the list; null when that is no longer known (their account is gone), and absent from an older server.
   * The name is null for someone without one, or who is no longer in the household.
   */
  addedBy?: { mine: boolean; name: string | null } | null;
}

export interface WishlistView {
  items: WishlistItem[];
  currency: string;
  /** False until the database step that creates the list has been run; the screen then says so kindly. */
  ready: boolean;
}

/** What someone in the household said about a wine, with the vintage it was about. */
export type WishTasting = TastingView & { year: number | null };

/**
 * ONE WISH AS A FULL WINE CARD (`GET /wishlist/:id`): the wish, and everything the household already knows about that
 * wine without owning a bottle of it. It is only read: nothing is looked up, written or paid for by opening it.
 */
export interface WishCardView {
  wish: WishlistItem;
  /** What the wine itself says, beside what is in the wish. */
  wine: { appellation: string | null; grapes: string[] };
  /** The household's newest label photo of this wine, of the wished vintage first; null without one. */
  image: ImageRef | null;
  /** The wine's published bottle picture, when there is one. */
  art: BottleArtRef | null;
  currency: string;
  /** The vintages of it in the cellar now, newest first, without a year last: each has a page of its own. */
  vintages: Array<{ vintageId: string; year: number | null; count: number }>;
  /** What people in the household said about this wine, whatever the vintage, newest first. */
  tastings: WishTasting[];
  /**
   * A profile that is already there: of the wished vintage, else of the one nearest to it, whose `year` the card then
   * says. In the person's language when there is one of that vintage. Null when none was ever made; it is not made from
   * here.
   */
  profile: {
    year: number | null;
    output: InsightOutput;
    generatedAt: string;
    /** The language its text is in, when that is clear. Absent from an older server. */
    language?: Locale | null;
  } | null;
}

/**
 * The vintage whose facts say most about a wish: the wished one, else the nearest year (the newer of two as near),
 * and for "any vintage" the newest. One without a year comes last. Undefined when there is none.
 */
export function nearestVintage<T extends { year: number | null }>(
  wished: number | null,
  vintages: readonly T[],
): T | undefined {
  const far = (year: number | null) =>
    year === null ? Infinity : wished === null ? 0 : Math.abs(year - wished);
  return [...vintages].sort(
    (a, b) =>
      (far(a.year) === far(b.year) ? 0 : far(a.year) - far(b.year)) || newestVintageFirst(a, b),
  )[0];
}

/** Newest vintage first, without a year last. */
export const newestVintageFirst = (
  a: { year: number | null },
  b: { year: number | null },
): number => (b.year ?? -1) - (a.year ?? -1);

/** The vintage of a wish as it was typed: a year, null for any vintage (left empty), undefined when it is no year. */
export function parseWishYear(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d{4}$/.test(trimmed)) return undefined;
  const year = Number(trimmed);
  return year >= 1800 && year <= 2100 ? year : undefined;
}
