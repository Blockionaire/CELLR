import {
  grapeNotes,
  grapesEdit,
  SaveTastingSchema,
  scoreOfStars,
  starsOf,
  UpdateWineSchema,
  BottleYearSchema,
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
  /** Null when the server cannot correct it, or not of this wine (`producerEditable`): then there is no field for it. */
  producer: string | null;
  name: string;
  region: string;
  /** "" for none. */
  countryCode: string;
  appellation: string;
  /** With commas between them; null when the server does not say (an older one): then there is no field for it. */
  grapes: string | null;
}

export const wineFormOf = (wine: WineDetail): WineForm => ({
  producer: wine.producerEditable ? wine.producer : null,
  name: wine.name,
  region: wine.region ?? "",
  countryCode: wine.countryCode ?? "",
  appellation: wine.appellation ?? "",
  grapes: wine.grapes?.join(", ") ?? null,
});

/** Whether the form holds a grape that cannot be saved: said once, before the rest of it is saved. */
export const grapesToTell = (wine: WineDetail, form: WineForm): boolean =>
  form.grapes !== null && grapeNotes(form.grapes, false, wine.grapes).unknown.length > 0;

export type WinePatch =
  { ok: true; patch: UpdateWine | null } | { ok: false; message: string | undefined };

/**
 * `wine`: as the form opened with it, never as it is by now: another member's change is not undone by a field nobody
 * touched. Only what changed goes in the patch (null when nothing did: nothing to send). The domain's schema decides what is
 * valid, and its first message is what the screen shows (errors.ts `checkText`).
 */
export function winePatch(wine: WineDetail, form: WineForm): WinePatch {
  const patch: UpdateWine = {};
  // with the one the person saw: the server does not put a correction over another member's
  if (form.producer !== null && form.producer.trim() !== wine.producer)
    Object.assign(patch, { producer: form.producer, producerWas: wine.producer });
  if (form.name.trim() !== wine.name) patch.name = form.name;
  if (form.region.trim() !== (wine.region ?? "")) patch.region = form.region;
  if (form.countryCode !== (wine.countryCode ?? ""))
    patch.countryCode = form.countryCode === "" ? null : form.countryCode;
  if (form.appellation.trim() !== (wine.appellation ?? "")) patch.appellation = form.appellation;
  if (form.grapes !== null) Object.assign(patch, grapesEdit(wine.grapes ?? [], form.grapes).patch);
  if (Object.keys(patch).length === 0) return { ok: true, patch: null };
  const parsed = UpdateWineSchema.safeParse(patch);
  return parsed.success
    ? { ok: true, patch: parsed.data }
    : { ok: false, message: parsed.error.issues[0]?.message };
}

// ---- The vintage of one bottle -----------------------------------------------------------------------

/**
 * The year typed for a bottle, by the web's rule (its edit-sheet.tsx): four digits, and one the domain takes: not
 * before 1800 and not still to come. Null: non-vintage. Undefined: not a year. The year it `has` is not judged again.
 */
export function correctedYear(
  text: string,
  nonVintage: boolean,
  has: number | null = null,
): number | null | undefined {
  if (nonVintage) return null;
  const trimmed = text.trim();
  if (!/^\d{4}$/.test(trimmed)) return undefined;
  const year = Number(trimmed);
  return year === has || BottleYearSchema.safeParse(year).success ? year : undefined;
}

// ---- How was it? -----------------------------------------------------------------------------------

/**
 * Stars as the app sets them, as the web's StarsInput (apps/web/src/ui/stars.tsx): a score of 1..10 (stars × 2) to a
 * tenth of a star, which the domain's ScoreSchema takes, never below 1.0 star. Sliding a finger across the stars sets
 * 1.0 to 5.0 in tenths (`scoreAtX`); tapping a star gives that many whole stars, and tapping the star that is
 * already full takes half a star off it (never below 1.0); the − and + buttons change it a tenth at a time
 * (`stepStars(…, "tenth")`), VoiceOver's swipes half a star (`stepStars(…, "half")`) and its actions a tenth.
 */
export function tapStar(score: number | null, star: number): number {
  const stars = score === null ? 0 : score / 2;
  return stars === star ? Math.max(scoreOfStars(1), star * 2 - 1) : star * 2;
}

/**
 * Half a star (the default) or a tenth of a star up or down, between 1.0 and 5.0 stars, as the web's slider: a step
 * up from none gives 1.0, a step down from 1.0 is no rating. By halves a rating between two halves goes to the next
 * half (4.2 up is 4.5, down is 4.0).
 */
export function stepStars(
  score: number | null,
  direction: 1 | -1,
  by: "half" | "tenth" = "half",
): number | null {
  if (score === null) return direction > 0 ? scoreOfStars(1) : null;
  const next =
    by === "half"
      ? (direction > 0 ? Math.floor(score + 1e-9) + 1 : Math.ceil(score - 1e-9) - 1) / 2
      : Math.round((starsOf(score) + direction / 10) * 10) / 10;
  if (next < 1) return direction > 0 ? scoreOfStars(1) : null;
  return scoreOfStars(Math.min(5, next));
}

/**
 * When a touch on the stars is a slide: only once it went `SLIDE_START` points sideways while it went less than
 * `SLIDE_SLANT` up or down (mostly sideways). A touch that went up or down first is the sheet's scroll and sets
 * nothing; one that moved less than `SLIDE_START` and let go is a tap. The gesture handler takes these as its
 * offsets (parts.tsx: the Pan's activeOffsetX and failOffsetY, the Tap's maxDistance).
 */
export const SLIDE_START = 10;
export const SLIDE_SLANT = 8;

/**
 * A slide that starts on the bottle above the stars (it is larger, and where a thumb scrolls the sheet): only once it
 * went this far sideways, still less than `SLIDE_SLANT` up or down, so a scroll begun there never changes a score.
 */
export const BOTTLE_SLIDE_START = 20;

/** What a slide leaves: where the finger let go, or, when something else took the touch, what it was before. */
export const slideEnd = (
  before: number | null,
  last: number | null,
  canceled: boolean,
): number | null => (canceled ? before : last);

/**
 * The score the slider works from. It sends a score before the screen has drawn it, so a render that still has an
 * older score than the last one sent is not taken for a change from outside (a second quick move must see the
 * first); once the screen has drawn the score sent, its scores count again.
 */
export class SentScore {
  private waitingFor: { score: number | null } | null = null;
  constructor(private current: number | null) {}

  get shown(): number | null {
    return this.current;
  }

  /** Remember `next` as sent; false when it is what is shown already. */
  send(next: number | null): boolean {
    if (next === this.current) return false;
    this.current = next;
    this.waitingFor = { score: next };
    return true;
  }

  /** The score a render was given. */
  rendered(score: number | null) {
    if (this.waitingFor) {
      if (score === this.waitingFor.score) this.waitingFor = null;
      return;
    }
    this.current = score;
  }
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
