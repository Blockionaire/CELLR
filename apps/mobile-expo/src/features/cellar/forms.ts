import {
  SaveTastingSchema,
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
 * Stars as the app sets them: whole and half stars (a score of 1..10, stars × 2), which the domain's score takes
 * (any tenth of a star is valid). Tapping a star gives that many; tapping the star that is already full takes half a
 * star off it. VoiceOver changes it in half stars (`stepStars`).
 */
export function tapStar(score: number | null, star: number): number {
  const stars = score === null ? 0 : score / 2;
  return stars === star ? star * 2 - 1 : star * 2;
}

/** Half a star up or down, from 0.5 to 5; below half a star is no rating. */
export function stepStars(score: number | null, direction: 1 | -1): number | null {
  const halves = score === null ? 0 : Math.round(score);
  const next = Math.min(10, Math.max(0, halves + direction));
  return next === 0 ? null : next;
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
