import { z } from "zod";
import type { BottleArtRef } from "./bottle-library";
import type { CellarItem } from "./cellar";
import {
  ANNOTATIONS_MAX,
  AnnotationDrinkSchema,
  AnnotationServingSchema,
  AnnotationWhereSchema,
  drinkAnnotation,
  whereAnnotation,
  type BottleAnnotation,
} from "./sommelier-annotate";
import { wineStock, WineStockSchema, type WineStock } from "./sommelier-stock";

/**
 * THE APP'S OWN FACTS FOR AN ANSWER'S WINES, FOR THE INTERACTIVE SCREEN (Sommelier Interactive UX 1.0, switch
 * `sommelier_interactive`; docs/sprints/sommelier-interactive-ux/UX_BLUEPRINT.md). The model reads the question; the
 * numbers and facts a card, a timeline or a planner shows are counted here, in code, from the household's own cellar
 * as it was read for the answer. Nothing in this part is the model's, and nothing here is a new rule:
 *
 *  - `stock` is `wineStock(item)` (sommelier-stock.ts), `drink` and `where` are what the part `annotate` computes
 *    (`drinkAnnotation`, `whereAnnotation`), `art` is the cellar item's published 2D picture;
 *  - `serving` is taken from the annotations the answer already carries, and only then. It is never computed a second
 *    time, and never when `annotate` is off: the model's words have then not been reconciled with the app's serving
 *    facts, and a card must not contradict the words above it.
 *
 * Kept with the answer as it was counted (`countedAt`): a kept answer shows its own numbers and says when they were
 * counted. A kept wine that is no longer sound is taken out of the part, and a part with no sound wine left is taken
 * off the answer (`withoutInvalidInteractive`); the answer stays.
 */

export interface InteractiveWine {
  /** One of the household's own vintages (a card of the answer, or the stock answer's wine). */
  vintageId: string;
  /** The library's published 2D bottle picture of the wine, when it has one. */
  art: BottleArtRef | null;
  stock: WineStock;
  drink: BottleAnnotation["drink"];
  where: BottleAnnotation["where"];
  /** Only from the answer's own annotations (part `annotate`); null otherwise, and when too little is known. */
  serving: BottleAnnotation["serving"];
}

export interface InteractiveAnswer {
  v: 1;
  /** When the cellar was counted for this answer (ISO, the service's clock). */
  countedAt: string;
  wines: InteractiveWine[];
}

/** At most this many wines in one answer's part (one per card). */
export const INTERACTIVE_WINES_MAX = ANNOTATIONS_MAX;

const BottleArtRefSchema: z.ZodType<BottleArtRef> = z.object({
  // The id becomes part of a URL (`bottleArtUrl`): only ever an id.
  id: z.uuid(),
  width: z.number().int().min(1).max(20_000),
  height: z.number().int().min(1).max(20_000),
  shared: z.boolean().exactOptional(),
});

export const InteractiveWineSchema: z.ZodType<InteractiveWine> = z
  .object({
    // The id becomes part of a link to the wine's page: only ever an id.
    vintageId: z.uuid(),
    art: BottleArtRefSchema.nullable(),
    stock: WineStockSchema,
    drink: AnnotationDrinkSchema,
    where: AnnotationWhereSchema,
    serving: AnnotationServingSchema,
  })
  // The stock is this wine's own: a count kept under another wine's id is not drawn.
  .refine((w) => w.stock.vintageId === w.vintageId, "stock of another wine")
  // A count that cannot be one (more free or reserved than there are bottles) is not drawn.
  .refine(
    ({ stock }) =>
      stock.free <= stock.bottles &&
      stock.reserved <= stock.bottles &&
      stock.free + stock.reserved <= stock.bottles,
    "stock that does not add up",
  );

export const InteractiveAnswerSchema: z.ZodType<InteractiveAnswer> = z.object({
  v: z.literal(1),
  countedAt: z.iso.datetime(),
  wines: z
    .array(InteractiveWineSchema)
    .min(1)
    .max(INTERACTIVE_WINES_MAX)
    .refine(
      (wines) => new Set(wines.map((w) => w.vintageId)).size === wines.length,
      "a wine twice",
    ),
});

/** The part's envelope: its version and counting time, checked whole; its wines are checked one by one. */
const InteractiveEnvelopeSchema = z.object({
  v: z.literal(1),
  countedAt: z.iso.datetime(),
  wines: z.array(z.unknown()).min(1),
});

/**
 * The part with its sound wines, else null. The envelope (`v`, `countedAt`, a list of wines) is checked whole: a
 * part that is not one is dropped entirely. Each wine is then checked on its own, so one wine that is no longer sound
 * costs only its own card its part (that card falls back to the ordinary bottle card) and the others keep theirs. In
 * order, a wine named twice once (its first sound entry), at most eight. No sound wine left: no part. The result is
 * always a sound `InteractiveAnswerSchema`.
 */
export function readInteractive(value: unknown): InteractiveAnswer | null {
  const envelope = InteractiveEnvelopeSchema.safeParse(value);
  if (!envelope.success) return null;
  const seen = new Set<string>();
  const wines: InteractiveWine[] = [];
  for (const entry of envelope.data.wines) {
    if (wines.length === INTERACTIVE_WINES_MAX) break;
    const wine = InteractiveWineSchema.safeParse(entry);
    if (!wine.success || seen.has(wine.data.vintageId)) continue;
    seen.add(wine.data.vintageId);
    wines.push(wine.data);
  }
  return wines.length === 0 ? null : { v: 1, countedAt: envelope.data.countedAt, wines };
}

/**
 * A kept answer with only the sound wines of its `interactive` part (`readInteractive`), or without the part when
 * none is left. The answer itself always stays: a turn of the conversation is never dropped, and a question is never
 * asked (or paid for) again, because of this part. An answer without the part is returned as it is; the part is
 * returned as checked (nothing beyond its shape).
 */
export function withoutInvalidInteractive<T extends object>(answer: T): T {
  if (!("interactive" in answer)) return answer;
  const { interactive, ...rest } = answer as T & { interactive?: unknown };
  const part = readInteractive(interactive);
  return (part ? { ...rest, interactive: part } : rest) as T;
}

/**
 * The part for these wines of the household's cellar, in this order (at most eight; a wine named twice counts once).
 * `annotations` are the answer's own, when it has them: the serving facts are theirs and nothing else's. Null when
 * there is no wine, or when no wine of what was built is sound (then the answer goes without the part; an unsound
 * wine alone is left out).
 */
export function interactiveFor(
  items: readonly CellarItem[],
  ctx: { annotations: readonly BottleAnnotation[] | null; now: Date },
): InteractiveAnswer | null {
  const seen = new Set<string>();
  const wines = items
    .filter((item) => !seen.has(item.vintageId) && seen.add(item.vintageId))
    .slice(0, INTERACTIVE_WINES_MAX)
    .map((item): InteractiveWine => ({
      vintageId: item.vintageId,
      art: item.art ?? null,
      stock: wineStock(item),
      drink: drinkAnnotation(item.drink),
      where: whereAnnotation(item),
      serving: ctx.annotations?.find((a) => a.vintageId === item.vintageId)?.serving ?? null,
    }));
  if (wines.length === 0 || Number.isNaN(ctx.now.getTime())) return null;
  return readInteractive({ v: 1, countedAt: ctx.now.toISOString(), wines });
}

// ---- The size of a kept answer -------------------------------------------------------------------------------

/**
 * The most bytes a kept answer may be: the database's own check on `sommelier_messages.answer`
 * (`octet_length(answer::text) <= 65536`, migration 0046). An answer over it is not kept, and a question whose answer
 * was not kept is asked of the model again on a retry: so the `interactive` part is left off an answer it would push
 * over (`withInteractiveIfKept`).
 */
export const KEPT_ANSWER_BYTES_MAX = 65_536;

const utf8 = new TextEncoder();

/**
 * The bytes of a value as the database measures a kept answer: the text form of `jsonb`, which is JSON with one
 * space after every colon and comma. (Keys with no value are not there, as in JSON.)
 */
export function keptAnswerBytes(value: unknown): number {
  const json = JSON.stringify(value);
  if (json === undefined) return 0;
  return utf8.encode(json).length + separators(value);
}
function separators(value: unknown): number {
  if (value === null || typeof value !== "object") return 0;
  if (Array.isArray(value))
    return Math.max(0, value.length - 1) + value.reduce<number>((n, v) => n + separators(v), 0);
  const kept = Object.values(value).filter((v) => v !== undefined && typeof v !== "function");
  // One space after each key's colon, one after each comma between the pairs.
  return (
    kept.length + Math.max(0, kept.length - 1) + kept.reduce<number>((n, v) => n + separators(v), 0)
  );
}

/**
 * The answer with its `interactive` part, unless that makes it too large to keep: then the answer as it was. The
 * answer itself is never changed for the part's sake.
 */
export function withInteractiveIfKept<T extends object>(
  answer: T,
  interactive: InteractiveAnswer | null,
): T & { interactive?: InteractiveAnswer } {
  if (!interactive) return answer;
  const whole = { ...answer, interactive };
  return keptAnswerBytes(whole) <= KEPT_ANSWER_BYTES_MAX ? whole : answer;
}

// ---- The drinking-window timeline's data rule ------------------------------------------------------------------

/** A window with both its years: the only kind a bar is drawn for. */
export interface DrinkTimeline {
  /** The window itself. */
  from: number;
  until: number;
  /** The years the bar spans: the window with room on both sides (and any year asked to be on it). */
  start: number;
  end: number;
}

/** Room on each side of the window: a quarter of its length, at least this many years. */
const TIMELINE_MARGIN_MIN = 2;
/** A year asked to be on the bar (the reader's "now") stretches it at most this far beyond the window. */
export const TIMELINE_REACH_MAX = 30;

const isYear = (y: number | null | undefined): y is number =>
  typeof y === "number" && Number.isInteger(y) && y >= 1800 && y <= 2200;

/**
 * The bar for a drinking window: its years, and the span drawn around them. Read from `from` and `until` only (no
 * peak, score or forecast: the annotation has none). Both years are needed: with one, or none, or years that do not
 * make a window, there is no bar (null) and the screen says it in words. `include` are years the bar should reach
 * when they are near enough (the reader's current year, for the "now" tick); one further away than
 * `TIMELINE_REACH_MAX` years from the window is left off the bar rather than squeezing the window to a sliver.
 */
export function drinkTimeline(
  window: { from: number | null; until: number | null },
  include: readonly number[] = [],
): DrinkTimeline | null {
  const { from, until } = window;
  if (!isYear(from) || !isYear(until) || from > until) return null;
  const margin = Math.max(TIMELINE_MARGIN_MIN, Math.ceil((until - from) / 4));
  let start = from - margin;
  let end = until + margin;
  for (const y of include) {
    if (!isYear(y)) continue;
    if (y < start && from - y <= TIMELINE_REACH_MAX) start = y - 1;
    if (y > end && y - until <= TIMELINE_REACH_MAX) end = y + 1;
  }
  return { from, until, start, end };
}

export type WindowPosition = "before" | "within" | "after";

/**
 * Where a year lies against the window: before it, within it (its first and last year included) or after it. From
 * `from` and `until` only. With one of the two, only what that year alone proves is said (before a known start, after
 * a known end); anything else is null: not known.
 */
export function windowPosition(
  year: number,
  window: { from: number | null; until: number | null },
): WindowPosition | null {
  if (!Number.isFinite(year)) return null;
  const from = isYear(window.from) ? window.from : null;
  const until = isYear(window.until) ? window.until : null;
  if (from !== null && until !== null && from > until) return null;
  if (from !== null && year < from) return "before";
  if (until !== null && year > until) return "after";
  return from !== null && until !== null ? "within" : null;
}

/** Where a year stands on the bar, 0 (its first year) to 1 (its last); a year off the bar is null. */
export function timelineFraction(year: number, timeline: DrinkTimeline): number | null {
  if (!Number.isFinite(year) || year < timeline.start || year > timeline.end) return null;
  return (year - timeline.start) / (timeline.end - timeline.start);
}
