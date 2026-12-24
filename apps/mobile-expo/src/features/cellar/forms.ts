import {
  SaveTastingSchema,
  scoreOfStars,
  starsOf,
  UpdateWineSchema,
  VintageYearSchema,
  type Descriptor,
  type SaveTasting,
  type UpdateWine,
  type WineDetail,
} from "@cellr/domain";

/**
 * The two forms of the wine's page, checked with the domain's own schemas before anything is sent, as the web's
 * sheets check them (apps/web/src/features/cellar/edit-sheet.tsx and rate-sheet.tsx).
 */

// ---- Edit the wine ---------------------------------------------------------------------------------

export interface WineForm {
  name: string;
  region: string;
  /** "" for none. */
  countryCode: string;
  appellation: string;
}

export const wineFormOf = (wine: WineDetail): WineForm => ({
  name: wine.name,
  region: wine.region ?? "",
  countryCode: wine.countryCode ?? "",
  appellation: wine.appellation ?? "",
});

export type WinePatch =
  { ok: true; patch: UpdateWine | null } | { ok: false; message: string | undefined };

/**
 * Only what changed goes in the patch (null when nothing did: nothing to send). The domain's schema decides what is
 * valid, and its first message is what the screen shows (errors.ts `checkText`).
 */
export function winePatch(wine: WineDetail, form: WineForm): WinePatch {
  const patch: UpdateWine = {};
  if (form.name.trim() !== wine.name) patch.name = form.name;
  if (form.region.trim() !== (wine.region ?? "")) patch.region = form.region;
  if (form.countryCode !== (wine.countryCode ?? ""))
    patch.countryCode = form.countryCode === "" ? null : form.countryCode;
  if (form.appellation.trim() !== (wine.appellation ?? "")) patch.appellation = form.appellation;
  if (Object.keys(patch).length === 0) return { ok: true, patch: null };
  const parsed = UpdateWineSchema.safeParse(patch);
  return parsed.success
    ? { ok: true, patch: parsed.data }
    : { ok: false, message: parsed.error.issues[0]?.message };
}

// ---- The vintage of one bottle -----------------------------------------------------------------------

/**
 * The year typed for a bottle, by the web's rule (its edit-sheet.tsx): four digits, one the domain takes, and at most
 * next year. Null: non-vintage. Undefined: not a year.
 */
export function correctedYear(
  text: string,
  nonVintage: boolean,
  thisYear: number,
): number | null | undefined {
  if (nonVintage) return null;
  const trimmed = text.trim();
  if (!/^\d{4}$/.test(trimmed)) return undefined;
  const year = Number(trimmed);
  return VintageYearSchema.safeParse(year).success && year <= thisYear + 1 ? year : undefined;
}

// ---- How was it? -----------------------------------------------------------------------------------

/**
 * Stars as the app sets them, as the web's StarsInput (apps/web/src/ui/stars.tsx): a score of 1..10 (stars × 2) to a
 * tenth of a star, which the domain's ScoreSchema takes. Sliding a finger across the stars sets 1.0 to 5.0 in tenths
 * (`scoreAtX`); tapping a star gives that many whole stars, and tapping the star that is already full takes half a
 * star off it; the − and + buttons and VoiceOver change it a tenth at a time (`stepStars(…, "tenth")`).
 */
export function tapStar(score: number | null, star: number): number {
  const stars = score === null ? 0 : score / 2;
  return stars === star ? star * 2 - 1 : star * 2;
}

/**
 * Half a star (the default) or a tenth of a star up or down, at most five. By halves the lowest is half a star; by
 * tenths it is one star, as the web's slider, so a step up from none or from an older half-star rating gives 1.0. A
 * step down from the lowest is no rating.
 */
export function stepStars(
  score: number | null,
  direction: 1 | -1,
  by: "half" | "tenth" = "half",
): number | null {
  if (by === "half") {
    const halves = score === null ? 0 : Math.round(score);
    const next = Math.min(10, Math.max(0, halves + direction));
    return next === 0 ? null : next;
  }
  if (score === null) return direction > 0 ? scoreOfStars(1) : null;
  const next = Math.min(5, Math.round((starsOf(score) + direction / 10) * 10) / 10);
  if (next >= 1) return scoreOfStars(next);
  return direction > 0 ? scoreOfStars(1) : null;
}

/** The gap between two stars of the slider, in points. */
export const STAR_GAP = 6;

/**
 * The score under a finger `x` points from the left edge of a row of five stars of `size` points, `STAR_GAP` apart:
 * across the stars, gaps included, snapped to a tenth of a star, at least 1.0 (the web's `scoreAt`).
 */
export function scoreAtX(x: number, size: number, gap = STAR_GAP): number {
  const unit = size + gap;
  const i = Math.max(0, Math.floor(x / unit));
  const stars = Math.min(5, i + Math.min(1, Math.max(0, (x - i * unit) / size)));
  return scoreOfStars(Math.max(1, Math.round(stars * 10) / 10));
}

/** Which star (1..5) a tap `x` points from the row's left edge lands on. */
export function starAtX(x: number, size: number, gap = STAR_GAP): number {
  return Math.min(5, Math.max(1, Math.floor(Math.max(0, x) / (size + gap)) + 1));
}

/**
 * What the phone feels when the stars change from `before` to `after`: nothing when they stay, a firm tap on a whole
 * star, a light tick on every other tenth.
 */
export function starFeel(before: number | null, after: number | null): "none" | "tick" | "whole" {
  if (before === after || after === null) return "none";
  return Number.isInteger(starsOf(after)) ? "whole" : "tick";
}

export interface TastingForm {
  score: number | null;
  words: Descriptor[];
  note: string;
}

export const tastingFormOf = (
  existing: { score: number | null; descriptors: Descriptor[]; note: string | null } | null,
): TastingForm => ({
  score: existing?.score ?? null,
  words: existing?.descriptors ?? [],
  note: existing?.note ?? "",
});

export type TastingInput =
  | { ok: true; tasting: SaveTasting }
  | { ok: false; empty: true }
  | { ok: false; empty: false; message: string | undefined };

/** Stars, a word or a note: at least one (the web says "Give it stars, a word or a note."). */
export function tastingInput(form: TastingForm): TastingInput {
  if (form.score === null && form.words.length === 0 && form.note.trim() === "")
    return { ok: false, empty: true };
  const parsed = SaveTastingSchema.safeParse({
    score: form.score,
    descriptors: form.words,
    note: form.note.trim() === "" ? null : form.note,
  });
  return parsed.success
    ? { ok: true, tasting: parsed.data }
    : { ok: false, empty: false, message: parsed.error.issues[0]?.message };
}
