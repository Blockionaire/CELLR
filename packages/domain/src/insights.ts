import { z } from "zod";
import { MAX_PRICE_CENTS } from "./cellar";
import { LOCALES, pickLocale, type Locale } from "./languages";

/**
 * WHAT ONLY THE HOUSEHOLD KNOWS, AND WHAT AN AI CAN ADD. Per bottle: bought or a gift (and from whom), and
 * whether it is being kept for an occasion. Per vintage: an AI-written profile (always an estimate, never a
 * fact) with a rough current value, and the household's own idea of the value.
 */

// ---- Per bottle ------------------------------------------------------------------------------------------

export const ACQUIRED_HOW = ["bought", "gift"] as const;
export type AcquiredHow = (typeof ACQUIRED_HOW)[number];

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable();

/** Replaces what is known about one bottle. A gift giver means nothing for a bought bottle, so it is dropped. */
export const BottleExtrasSchema = z
  .object({
    acquiredHow: z.enum(ACQUIRED_HOW).nullable(),
    giftFrom: text(120),
    occasionTitle: text(120),
    /** The day it is meant for. */
    occasionOn: z.iso.date().nullable(),
  })
  .refine((v) => v.occasionOn === null || v.occasionTitle !== null, {
    message: "Say what the occasion is.",
    path: ["occasionTitle"],
  })
  .transform((v) => ({ ...v, giftFrom: v.acquiredHow === "gift" ? v.giftFrom : null }));
export type BottleExtras = z.infer<typeof BottleExtrasSchema>;
export type BottleExtrasInput = z.input<typeof BottleExtrasSchema>;

export interface BottleExtrasView extends BottleExtras {
  bottleId: string;
}

export const NO_EXTRAS: BottleExtras = {
  acquiredHow: null,
  giftFrom: null,
  occasionTitle: null,
  occasionOn: null,
};

/** "About this bottle" as a form holds it: words as typed, "" for what is not said. The web and the app share it. */
export interface ExtrasDraft {
  acquiredHow: AcquiredHow | "";
  giftFrom: string;
  occasionTitle: string;
  /** YYYY-MM-DD, or blank. */
  occasionOn: string;
}

export const EMPTY_EXTRAS_DRAFT: ExtrasDraft = {
  acquiredHow: "",
  giftFrom: "",
  occasionTitle: "",
  occasionOn: "",
};

/** What is known about a bottle, as the form starts with it. */
export const extrasDraftOf = (e: BottleExtras | undefined): ExtrasDraft =>
  e
    ? {
        acquiredHow: e.acquiredHow ?? "",
        giftFrom: e.giftFrom ?? "",
        occasionTitle: e.occasionTitle ?? "",
        occasionOn: e.occasionOn ?? "",
      }
    : EMPTY_EXTRAS_DRAFT;

/** The draft as the API wants it (BottleExtrasSchema): empty things are nulls. */
export const extrasInputOf = (d: ExtrasDraft): BottleExtrasInput => ({
  acquiredHow: d.acquiredHow === "" ? null : d.acquiredHow,
  giftFrom: d.giftFrom,
  occasionTitle: d.occasionTitle,
  occasionOn: d.occasionOn === "" ? null : d.occasionOn,
});

export const hasExtrasDraft = (d: ExtrasDraft): boolean =>
  d.acquiredHow !== "" || d.occasionTitle.trim() !== "" || d.occasionOn !== "";

/**
 * Bottles of one wine that are kept for an occasion (and not yet past it): so Tonight and the sommelier can say
 * "this one is reserved for Christmas dinner" instead of suggesting it blindly.
 */
export interface Reservation {
  /** How many bottles of the wine are reserved. */
  count: number;
  /** The soonest occasion. */
  title: string;
  /** Its day, or null when no day was given. */
  on: string | null;
  /**
   * Which sizes the reserved bottles are (ml, how many), when known: each reservation is of one bottle
   * (`bottle_extras.bottle_id`), and each bottle has its size. Absent: not known (the count alone).
   */
  formats?: Array<{ ml: number; count: number }> | undefined;
}

/** A bottle being kept for something: shown on Home when it is near, and on the wine itself. */
export interface Reminder {
  bottleId: string;
  vintageId: string;
  producer: string;
  wineName: string;
  year: number | null;
  title: string;
  /** YYYY-MM-DD */
  on: string;
  /** Negative = the day has passed and the bottle is still here. */
  daysUntil: number;
}

export interface RemindersView {
  /** False until the database step for this has been taken. */
  ready: boolean;
  items: Reminder[];
}

/** Whole days from `today` to `on`, both as calendar dates (no clock, no time zones involved). */
export function daysUntil(on: string, today: string): number {
  const day = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((day(on) - day(today)) / 86_400_000);
}

/** How far ahead Home looks, and how long after the day a forgotten bottle is still mentioned. */
export const REMINDER_AHEAD_DAYS = 45;
export const REMINDER_BEHIND_DAYS = 14;

/** "Today", "Tomorrow", "In 5 days" as a key plus a number; the screen supplies the words. */
export function reminderWhen(days: number): "overdue" | "today" | "tomorrow" | "days" {
  return days < 0 ? "overdue" : days === 0 ? "today" : days === 1 ? "tomorrow" : "days";
}

// ---- Per vintage: the AI's profile ----------------------------------------------------------------------

export const INSIGHT_CONFIDENCE = ["low", "medium", "high"] as const;

/** Families of aromas, as wine apps group them; each has a colour and an icon on screen. */
export const FLAVOR_GROUPS = [
  "red_fruit",
  "black_fruit",
  "citrus",
  "tree_fruit",
  "tropical",
  "dried_fruit",
  "floral",
  "herbal",
  "spice",
  "oak",
  "earth",
  "mineral",
  "nutty",
  "sweet",
] as const;
export type FlavorGroup = (typeof FLAVOR_GROUPS)[number];

/** Kinds of food, each with an icon on screen. */
export const PAIRING_KINDS = [
  "beef",
  "lamb",
  "pork",
  "poultry",
  "game",
  "fish",
  "shellfish",
  "cheese",
  "pasta",
  "vegetarian",
  "spicy",
  "dessert",
  "aperitif",
] as const;
export type PairingKind = (typeof PAIRING_KINDS)[number];

/**
 * Which version of the profile a stored one is. A profile is written once and then stays as it is; a newer
 * version only fills in what an older one did not have yet (see `mergeInsight`), except that an older profile
 * that was never sure of itself is written again once (see `profileUpgrade`).
 */
export const PROFILE_VERSION = 6;

/**
 * What a profile's facts rest on, strongest first: pages about this exact wine; what is known about the producer;
 * what the appellation's own rules fix (Barolo is Nebbiolo); or only a style estimate for the region and colour.
 */
export const INSIGHT_EVIDENCE = [
  "exact_wine",
  "producer",
  "appellation_rules",
  "style_estimate",
] as const;
export type InsightEvidence = (typeof INSIGHT_EVIDENCE)[number];

/** What the model says. Everything is checked afterwards; nothing here is trusted as it comes. */
export const RawInsightSchema = z.object({
  summary: z.string(),
  style: z.string(),
  grapes: z.array(z.string()),
  tasting: z.string(),
  serving_temp_min_c: z.number().nullable(),
  serving_temp_max_c: z.number().nullable(),
  decant_minutes: z.number().nullable(),
  abv_percent: z.number().nullable(),
  drink_from_year: z.number().nullable(),
  drink_until_year: z.number().nullable(),
  country_code: z.string().nullable(),
  region: z.string().nullable(),
  appellation: z.string().nullable(),
  pairings: z.array(z.string()),
  aging: z.string(),
  // 1 (light, soft, dry, gentle) … 5 (full, firm, sweet, sharp); null when unsure or not applicable
  body: z.number().nullable(),
  tannin: z.number().nullable(),
  sweetness: z.number().nullable(),
  acidity: z.number().nullable(),
  flavors: z.array(z.object({ group: z.enum(FLAVOR_GROUPS), notes: z.array(z.string()) })),
  pairing_kinds: z.array(z.enum(PAIRING_KINDS)),
  confidence: z.enum(INSIGHT_CONFIDENCE),
  evidence: z.enum(INSIGHT_EVIDENCE),
  sources: z.array(z.object({ name: z.string(), url: z.string() })),
});
export type RawInsight = z.infer<typeof RawInsightSchema>;

/** What is kept, shown and stored: checked, tidy, and always labelled as an estimate by the screen. */
export const InsightOutputSchema = z.object({
  summary: z.string().max(700),
  style: z.string().max(200),
  grapes: z.array(z.string().max(60)).max(8),
  tasting: z.string().max(500),
  serving: z.object({ minC: z.number(), maxC: z.number() }).nullable(),
  decantMinutes: z.number().int().min(0).max(240).nullable(),
  /** Alcohol by volume as typically bottled; profiles saved before this existed have none. */
  abvPercent: z.number().min(0.5).max(25).nullable().default(null),
  /** The calendar years in which this wine drinks well, as the model knows it; profiles from before have none. */
  drinkWindow: z
    .object({ from: z.number().int(), until: z.number().int() })
    .nullable()
    .default(null),
  pairings: z.array(z.string().max(80)).max(6),
  aging: z.string().max(400),
  /** How it feels, 1–5 on each scale (as wine apps show it); null for a scale the model was unsure of. */
  structure: z
    .object({
      body: z.number().int().min(1).max(5).nullable(),
      tannin: z.number().int().min(1).max(5).nullable(),
      sweetness: z.number().int().min(1).max(5).nullable(),
      acidity: z.number().int().min(1).max(5).nullable(),
    })
    .nullable()
    .default(null),
  /** The aromas, grouped by family, strongest family first. */
  flavors: z
    .array(z.object({ group: z.enum(FLAVOR_GROUPS), notes: z.array(z.string().max(40)).max(6) }))
    .max(5)
    .default([]),
  pairingKinds: z.array(z.enum(PAIRING_KINDS)).max(6).default([]),
  /** Profiles from before versions were kept count as version 1. */
  version: z.number().int().min(1).default(1),
  /** Only in profiles from before values had their own history (see valuations). */
  value: z
    .object({
      lowCents: z.number().int().min(1),
      highCents: z.number().int().min(1),
      currency: z.string().regex(/^[A-Z]{3}$/),
      basis: z.string().max(240),
    })
    .nullable()
    .default(null),
  confidence: z.enum(INSIGHT_CONFIDENCE),
  /** What the facts rest on; null for profiles from before this was kept. */
  evidence: z.enum(INSIGHT_EVIDENCE).nullable().default(null),
  /**
   * Whether the profile came from a web research call that completed with at least one search. False for a
   * profile written without search (the search failed, was not run, or from before): it may be researched later.
   */
  researched: z.boolean().default(false),
  /** Pages about this wine that the search provider reports it consulted; empty when none (or from before). */
  sources: z
    .array(z.object({ name: z.string().max(80), url: z.string().max(500) }))
    .max(5)
    .default([]),
});
export type InsightOutput = z.infer<typeof InsightOutputSchema>;

/** Text from a model: one tidy line, no control characters, never longer than a field allows. */
function clean(value: string, max: number): string {
  return (
    value
      // eslint-disable-next-line no-control-regex -- stripping control characters is the point
      .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max)
      .trim()
  );
}

const list = (values: readonly string[], max: number, length: number): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const c = clean(v, length);
    if (c !== "" && !seen.has(c.toLowerCase())) {
      seen.add(c.toLowerCase());
      out.push(c);
    }
    if (out.length === max) break;
  }
  return out;
};

/**
 * Where the wine is from, as the AI knows it, to fill in what the person left empty. Only an answer the model is
 * not unsure about is used, and only well-formed values; the caller adds just the fields that are still empty.
 */
export function checkOrigin(
  raw: RawInsight,
  /** The checked profile: its confidence and evidence count, never the model's own claim. */
  checked: Pick<InsightOutput, "confidence" | "evidence">,
): {
  countryCode?: string;
  region?: string;
  appellation?: string;
} {
  if (checked.confidence === "low" || checked.evidence === "style_estimate") return {};
  const text = (v: string | null, max: number) => {
    const t = (v ?? "").replace(/\s+/g, " ").trim();
    return t.length >= 2 && t.length <= max ? t : null;
  };
  const country = (raw.country_code ?? "").trim().toUpperCase();
  const region = text(raw.region, 120);
  const appellation = text(raw.appellation, 160);
  return {
    ...(/^[A-Z]{2}$/.test(country) ? { countryCode: country } : {}),
    ...(region ? { region } : {}),
    ...(appellation ? { appellation } : {}),
  };
}

/**
 * Plausibility, in code and not in the prompt. A temperature that cannot be right, or a value range that is
 * absurd (reversed, or the high more than ten times the low), is dropped rather than shown; what is left has
 * its confidence lowered when the value had to go. Returns null when there is no profile worth keeping.
 */
export function checkInsight(
  raw: RawInsight,
  /** The harvest year, to judge the drinking window against (null = non-vintage: no window is kept). */
  year: number | null = null,
  /** The pages the search provider reports it consulted; only those can be a profile's sources. */
  consulted: readonly string[] = [],
  /** Whether a web search really ran for this answer (see `researched`). */
  researched = false,
): InsightOutput | null {
  const summary = clean(raw.summary, 700);
  if (summary === "") return null;

  const min = raw.serving_temp_min_c;
  const max = raw.serving_temp_max_c;
  const serving =
    min !== null && max !== null && min >= 4 && max <= 20 && min <= max
      ? { minC: Math.round(min), maxC: Math.round(max) }
      : null;

  const decant =
    raw.decant_minutes !== null && raw.decant_minutes >= 0 && raw.decant_minutes <= 240
      ? Math.round(raw.decant_minutes)
      : null;

  const abv =
    raw.abv_percent !== null && raw.abv_percent >= 0.5 && raw.abv_percent <= 25
      ? Math.round(raw.abv_percent * 10) / 10
      : null;

  // The drinking window: whole years, never before the harvest, never longer than a lifetime, never reversed.
  const wFrom = raw.drink_from_year !== null ? Math.round(raw.drink_from_year) : null;
  const wUntil = raw.drink_until_year !== null ? Math.round(raw.drink_until_year) : null;
  const drinkWindow =
    year !== null &&
    wFrom !== null &&
    wUntil !== null &&
    wFrom >= year &&
    wUntil > wFrom &&
    wUntil - year <= 80
      ? { from: wFrom, until: wUntil }
      : null;

  const scale = (v: number | null) => (v !== null && v >= 1 && v <= 5 ? Math.round(v) : null);
  const structure = {
    body: scale(raw.body),
    tannin: scale(raw.tannin),
    sweetness: scale(raw.sweetness),
    acidity: scale(raw.acidity),
  };
  const seenGroups = new Set<string>();
  const flavors = raw.flavors
    .filter((f) => !seenGroups.has(f.group) && seenGroups.add(f.group))
    .map((f) => ({ group: f.group, notes: list(f.notes, 6, 40) }))
    .filter((f) => f.notes.length > 0)
    .slice(0, 5);

  // What the facts rest on, in code: "this exact wine" needs a page about it that the search reports; a bare
  // style estimate names no grapes and no precise alcohol (those would be product facts it does not have), and
  // confidence never claims more than the evidence carries.
  const sources = verifiedSources(raw.sources, consulted);
  const evidence: InsightEvidence =
    raw.evidence === "exact_wine" && sources.length === 0 ? "producer" : raw.evidence;
  const ceiling: Record<InsightEvidence, (typeof INSIGHT_CONFIDENCE)[number]> = {
    exact_wine: "high",
    producer: "medium",
    appellation_rules: "medium",
    style_estimate: "low",
  };
  const rank = (c: (typeof INSIGHT_CONFIDENCE)[number]) => INSIGHT_CONFIDENCE.indexOf(c);
  const confidence =
    rank(raw.confidence) <= rank(ceiling[evidence]) ? raw.confidence : ceiling[evidence];
  const estimateOnly = evidence === "style_estimate";

  return {
    summary,
    style: clean(raw.style, 200),
    grapes: estimateOnly ? [] : list(raw.grapes, 8, 60),
    tasting: clean(raw.tasting, 500),
    serving,
    decantMinutes: decant,
    abvPercent: estimateOnly ? null : abv,
    drinkWindow,
    pairings: list(raw.pairings, 6, 80),
    aging: clean(raw.aging, 400),
    structure: Object.values(structure).some((v) => v !== null) ? structure : null,
    flavors,
    pairingKinds: [...new Set(raw.pairing_kinds)].slice(0, 6),
    version: PROFILE_VERSION,
    value: null,
    confidence,
    evidence,
    researched,
    sources,
  };
}

/** A profile written without its research may try the research again after this long (an explicit ask). */
export const RESEARCH_RETRY_HOURS = 24;

/**
 * What asking again does for a stored profile. "none": it is current, nothing is asked (no paid call). "fill":
 * an old but sure profile keeps its words and only gains what it lacks. "replace": an older profile that was
 * not sure of itself (often generic regional filler) is written again from research. "research": a current
 * profile that was written without its research (the search failed or did not run) may try the research once
 * more, at most once a day. A profile whose research completed is final, whatever it found.
 */
export function profileUpgrade(
  stored: InsightOutput,
  generatedAt: string | null = null,
  now: Date = new Date(),
): "none" | "fill" | "replace" | "research" {
  if (stored.version >= PROFILE_VERSION) {
    if (stored.researched) return "none";
    const at = generatedAt ? Date.parse(generatedAt) : NaN;
    return Number.isFinite(at) && now.getTime() - at >= RESEARCH_RETRY_HOURS * 3_600_000
      ? "research"
      : "none";
  }
  if (stored.confidence === "high") return stored.version < 5 ? "fill" : "none";
  return "replace";
}

// ---- Shared wine profiles: research a wine once, reuse it in every household --------------------------------

/** The languages profiles are written in; a shared profile is reused only in its own language. */
export const PROFILE_LANGUAGES = LOCALES;
export type ProfileLanguage = Locale;
export const profileLanguage = (locale: string): ProfileLanguage => pickLocale([locale]);

/**
 * Whether a checked profile is good enough to be reused by other households for the same wine and vintage. Strict
 * on purpose (a missed reuse costs one research call; a wrong one shows a stranger the wrong wine):
 * - the current profile version, from research that really ran, resting on pages about this exact wine (at least
 *   one verified source), with high confidence (after `checkInsight` capped it by the evidence);
 * - no value (prices are private to a household and change; valuations are kept apart);
 * - nothing that contradicts the wine as the catalogue knows it: its country, and a drinking window that starts
 *   before the harvest (non-vintage keeps no window at all).
 * The model's own confidence claim alone never qualifies a profile.
 */
export function shareableInsight(
  output: InsightOutput,
  wine: { year: number | null; countryCode: string | null },
  /** What the model said about where it is from (the raw answer), when there is one. */
  claimedCountry: string | null = null,
): boolean {
  if (output.version < PROFILE_VERSION) return false;
  if (!output.researched || output.evidence !== "exact_wine" || output.confidence !== "high")
    return false;
  if (output.sources.length === 0 || output.value !== null) return false;
  if (output.summary.trim() === "") return false;
  const country = claimedCountry?.trim().toUpperCase() || null;
  if (country && wine.countryCode && country !== wine.countryCode) return false;
  if (output.drinkWindow && (wine.year === null || output.drinkWindow.from < wine.year))
    return false;
  return true;
}

/**
 * A shared profile as it comes back from the database, checked again before any household sees it: it must still
 * be a valid profile of the current version that meets the same bar. Anything else is not used.
 */
export function reusableInsight(
  stored: unknown,
  wine: { year: number | null; countryCode: string | null },
): InsightOutput | null {
  const parsed = InsightOutputSchema.safeParse(stored);
  if (!parsed.success) return null;
  return shareableInsight(parsed.data, wine) ? parsed.data : null;
}

/**
 * A profile is written once and then stays: the person reads the same description, tastes and aromas every time.
 * A newer kind of profile only fills in what the stored one lacks (an empty list, a missing number), never more.
 */
export function mergeInsight(stored: InsightOutput, fresh: InsightOutput): InsightOutput {
  const text = (a: string, b: string) => (a.trim() !== "" ? a : b);
  const items = <T>(a: T[], b: T[]) => (a.length > 0 ? a : b);
  return {
    ...stored,
    summary: text(stored.summary, fresh.summary),
    style: text(stored.style, fresh.style),
    tasting: text(stored.tasting, fresh.tasting),
    aging: text(stored.aging, fresh.aging),
    grapes: items(stored.grapes, fresh.grapes),
    pairings: items(stored.pairings, fresh.pairings),
    serving: stored.serving ?? fresh.serving,
    decantMinutes: stored.decantMinutes ?? fresh.decantMinutes,
    abvPercent: stored.abvPercent ?? fresh.abvPercent,
    drinkWindow: stored.drinkWindow ?? fresh.drinkWindow,
    structure: stored.structure ?? fresh.structure,
    flavors: items(stored.flavors, fresh.flavors),
    pairingKinds: items(stored.pairingKinds, fresh.pairingKinds),
    evidence: stored.evidence ?? fresh.evidence,
    researched: stored.researched || fresh.researched,
    sources: items(stored.sources, fresh.sources),
    version: Math.max(stored.version, fresh.version),
  };
}

// ---- Per vintage: what a bottle is worth, with sources ---------------------------------------------------

/** A new value may be looked up at most this often per vintage: prices move slowly, and a lookup costs money. */
export const VALUATION_INTERVAL_DAYS = 30;

/**
 * After a lookup that found no price, the next one (which costs as much) waits this long. Shops' stock and what a
 * search finds change over weeks: a week later the answer is mostly the same "no", and a month is long for someone who
 * has no price at all yet. A lookup that failed (a timeout, the AI away) has no answer and no wait.
 */
export const PRICE_MISS_WAIT_DAYS = 14;

/**
 * What kind of price a page shows. `shop`: one bottle, as a consumer pays it, tax included. `auction`: one bottle at an
 * auction. `ex_tax`: without tax or duty (in bond, trade, or a shelf price before sales tax: `SALES_TAX_LATER`).
 * `per_case`: only for several bottles together.
 */
export const PRICE_KINDS = ["shop", "auction", "ex_tax", "per_case"] as const;

/**
 * Where a shop's price is normally without the sales tax, which is added at the till: the United States and Canada. A
 * page's price in these currencies counts without it and says so (`exTax`); one converted from another currency does not,
 * that is a price in bond or for the trade.
 */
const SALES_TAX_LATER: ReadonlySet<string> = new Set(["USD", "CAD"]);

/** What the AI read on the pages it found. The range of its own that it is asked for is not read. */
export const RawValuationSchema = z.object({
  basis: z.string(),
  sources: z.array(
    z.object({
      name: z.string(),
      url: z.string(),
      /** The price on that page for one bottle, in the stated currency; null when the page shows none. */
      price: z.number().nullable(),
      /** The vintage the page offers; null for a non-vintage wine or when the page does not say. */
      vintage: z.number().nullable(),
      /** The bottle size on that page, in millilitres; null when the page does not say. */
      bottle_ml: z.number().nullable(),
      /** The page is about this producer's wine of this name (not another cuvée or a second wine). */
      same_wine: z.boolean(),
      /** Absent when the question does not ask for it, as the present one (wine_valuation@v2): a shop's price then. */
      kind: z.enum(PRICE_KINDS).optional(),
      /** The page has the price in another currency; the AI converted it. Absent like `kind`. */
      converted: z.boolean().optional(),
    }),
  ),
});
export type RawValuation = z.infer<typeof RawValuationSchema>;

export interface ValuationSource {
  name: string;
  url: string;
  /** The page does not say which bottle size its price is for; absent when it says 750 ml. */
  sizeUnknown?: true;
  /** An auction's price, not a shop's. */
  auction?: true;
  /** The page has its price in another currency: the amount was converted, so it is about right. */
  converted?: true;
  /** A shelf price in the United States or Canada: sales tax comes on top. */
  exTax?: true;
}

export interface Valuation {
  lowCents: number;
  highCents: number;
  currency: string;
  basis: string;
  /** The web pages the prices were read from; empty for values from before sources were kept. */
  sources: ValuationSource[];
  valuedAt: string;
}

/**
 * What OTHER vintages of the same wine cost, when no page had the person's own: an indication with its pages. Never a
 * value: it is no `Valuation`, and no total, history or export reads it.
 */
export interface OtherVintages {
  /** The middle one of the prices found, per bottle. */
  cents: number;
  currency: string;
  /** The oldest and the youngest vintage those prices are for. */
  fromYear: number;
  toYear: number;
  sources: ValuationSource[];
}

/** "2018–2020", or "2019" when there is one. */
export const yearsText = ({ fromYear, toYear }: Pick<OtherVintages, "fromYear" | "toYear">) =>
  fromYear === toYear ? String(fromYear) : `${fromYear}–${toYear}`;

/** The latest lookup, when it found no price: when that was, and what other vintages cost if it saw that. */
export interface PriceMiss {
  lookedUpAt: string;
  otherVintages: OtherVintages | null;
}

/**
 * Why no page counted: the check, in this order, after which none was left. `not_opened`: the search provider does not
 * report the page. `no_price`: none for one bottle as a consumer pays it. `price_spread`: pages did fit, but their prices
 * were too far apart to be one bottle's.
 */
export const PRICE_MISS_REASONS = [
  "no_source",
  "not_opened",
  "other_wine",
  "no_price",
  "other_size",
  "other_vintage",
  "vintage_not_stated",
  "price_spread",
] as const;
export type PriceMissReason = (typeof PRICE_MISS_REASONS)[number];

/** A page address without tracking bits, or null when it is not a plain https page. */
function cleanUrl(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:") return null;
    for (const key of [...url.searchParams.keys()])
      if (key.startsWith("utm_") || key === "srsltid" || key === "gclid" || key === "fbclid")
        url.searchParams.delete(key);
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

/**
 * The same page, however it was written: lower-case host without "www.", no tracking bits, no fragment, no
 * trailing slash, sorted query. Two addresses are the same page only when these match: same site is not enough.
 */
export function samePageKey(value: string): string | null {
  const url = cleanUrl(value);
  if (!url) return null;
  url.searchParams.sort();
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "") || "/";
  return `${host}${path}${url.search}`;
}

/** What a source says about its price, only what is true: as it is checked, stored and read back. */
export const sourceMarks = (s: {
  sizeUnknown?: unknown;
  auction?: unknown;
  converted?: unknown;
  exTax?: unknown;
}): Pick<ValuationSource, "sizeUnknown" | "auction" | "converted" | "exTax"> => ({
  ...(s.sizeUnknown === true ? { sizeUnknown: true as const } : {}),
  ...(s.auction === true ? { auction: true as const } : {}),
  ...(s.converted === true ? { converted: true as const } : {}),
  ...(s.exTax === true ? { exTax: true as const } : {}),
});

/** Those marks as the words beside a source (`insights.<key>`). */
export const sourceNotes = (s: ValuationSource) => [
  ...(s.auction ? (["valueAuctionNote"] as const) : []),
  ...(s.converted ? (["valueConverted"] as const) : []),
  ...(s.exTax ? (["valueExTax"] as const) : []),
  ...(s.sizeUnknown ? (["valueSizeUnknown"] as const) : []),
];

const hostOf = (key: string) => key.slice(0, key.indexOf("/"));

/**
 * The named pages that are among the pages the search provider itself reports (exactly, not merely on the same site; an
 * address the model chose to open is not among them by that alone, server/ai/openai.ts). This proves the page was in the search, not that every detail read from it is right.
 */
function verifiedSources(
  claimed: ReadonlyArray<{ name: string; url: string }>,
  consulted: readonly string[],
): ValuationSource[] {
  const reported = new Set(consulted.flatMap((u) => samePageKey(u) ?? []));
  const seen = new Set<string>();
  const out: ValuationSource[] = [];
  for (const s of claimed) {
    const key = samePageKey(s.url);
    const url = cleanUrl(s.url);
    if (!key || !url || !reported.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ name: clean(s.name, 80) || url.hostname, url: url.href.slice(0, 500) });
    if (out.length === 5) break;
  }
  return out;
}

type RawOffer = RawValuation["sources"][number];
const BOTTLE_ML = 750;

/**
 * How close a price without a bottle size must be to the middle one of the prices for a stated 750 ml, to count beside
 * them. A half bottle costs a little over half a bottle and a magnum about double, a case far more: all of them outside.
 */
export const SIZE_UNKNOWN_WITHIN = 0.25;

/**
 * When NO page states the size, how close together all their prices must be: the lowest at least this part of the highest,
 * however many there are. Which of them would be the odd one out is not known, so none is left out: 60, 60 and 100 give
 * no price.
 */
export const SIZE_UNSTATED_SPREAD = 0.8;

const centsOf = (s: RawOffer) => Math.round(s.price! * 100);

/** The middle one of these amounts (of the two in the middle, their mean). */
function middleOf(cents: readonly number[]): number {
  const sorted = [...cents].sort((a, b) => a - b);
  const middle = (sorted.length - 1) / 2;
  return Math.round((sorted[Math.floor(middle)]! + sorted[Math.ceil(middle)]!) / 2);
}

/**
 * The pages of these offers and the prices read on them, low to high; null when they cannot be one bottle's. A price
 * whose page does not state the size counts only near those that do (`SIZE_UNKNOWN_WITHIN`), so that a case or a half
 * bottle is not averaged in; when none does, all of them must agree (`SIZE_UNSTATED_SPREAD`).
 */
function pricesOn(
  offers: readonly RawOffer[],
  consulted: readonly string[],
): { cents: number[]; offers: RawOffer[]; sources: ValuationSource[] } | null {
  const stated = offers.filter((s) => s.bottle_ml !== null).map(centsOf);
  if (stated.length === 0) {
    const all = offers.map(centsOf);
    if (Math.min(...all) < SIZE_UNSTATED_SPREAD * Math.max(...all)) return null;
  }
  const middle = middleOf(stated);
  const near =
    stated.length === 0
      ? offers
      : offers.filter(
          (s) =>
            s.bottle_ml !== null || Math.abs(centsOf(s) - middle) <= SIZE_UNKNOWN_WITHIN * middle,
        );
  const pages = verifiedSources(near, consulted);
  const on = (page: ValuationSource) =>
    near.filter((s) => samePageKey(s.url) === samePageKey(page.url));
  const read = pages.flatMap(on);
  const sources = pages.map((page) => ({
    ...page,
    ...sourceMarks({
      sizeUnknown: on(page).some((s) => s.bottle_ml === null),
      auction: on(page).some((s) => s.kind === "auction"),
      converted: on(page).some((s) => s.converted),
      exTax: on(page).some((s) => s.kind === "ex_tax"),
    }),
  }));
  const cents = read.map(centsOf).sort((a, b) => a - b);
  const low = cents[0];
  const high = cents.at(-1);
  if (low === undefined || high === undefined) return null;
  if (low < 1 || high > MAX_PRICE_CENTS || high > low * 10) return null;
  return { cents, offers: read, sources };
}

/** A value from one shop's asking price, or a market range seen at several independent sites. */
export type ValuationKind = "single_offer" | "market";

export function valuationKind(v: Pick<Valuation, "sources">): ValuationKind {
  const hosts = new Set(
    v.sources.flatMap((s) => (samePageKey(s.url) ? [hostOf(samePageKey(s.url)!)] : [])),
  );
  return hosts.size >= 2 ? "market" : "single_offer";
}

export interface ValuationCheck {
  /** Null when no page counted. */
  valuation: Omit<Valuation, "valuedAt"> | null;
  /** Only without a valuation. */
  otherVintages: OtherVintages | null;
  /** Null with a valuation. */
  reason: PriceMissReason | null;
}

/**
 * What the AI found a bottle sells for, checked in code. A page counts only when the search provider itself reports that
 * exact page, and the AI read it as this producer's wine, the same vintage, with a price for one bottle as a consumer or
 * a bidder pays it (never per case; without tax only where a shelf price is, `SALES_TAX_LATER`), and not of another bottle size. A page that does not state the size
 * counts only near the others (`pricesOn`) and says so (`sizeUnknown`), as an auction and a converted amount do. The
 * range is the lowest and highest of those prices: one site is that shop's asking price, two or more a market range.
 * That the page was in the search is proven; the price, vintage and size are what the AI read there. No such page, no
 * value.
 *
 * Without one, pages that pass everything but the vintage give `otherVintages`. A page that names no vintage gives
 * nothing: it may be any.
 */
export function checkValuation(
  raw: RawValuation,
  currency: string,
  /** The pages the search provider itself reports (`AiResult.consulted`). */
  consulted: readonly string[],
  /** The vintage asked about (null = non-vintage). */
  year: number | null = null,
): ValuationCheck {
  const miss = (
    reason: PriceMissReason,
    otherVintages: OtherVintages | null = null,
  ): ValuationCheck => ({ valuation: null, otherVintages, reason });
  const seen = new Set(consulted.flatMap((u) => samePageKey(u) ?? []));
  const checks: ReadonlyArray<[PriceMissReason, (s: RawOffer) => boolean]> = [
    ["not_opened", (s) => seen.has(samePageKey(s.url) ?? "")],
    ["other_wine", (s) => s.same_wine],
    [
      "no_price",
      (s) =>
        s.price !== null &&
        s.price > 0 &&
        s.kind !== "per_case" &&
        (s.kind !== "ex_tax" || (SALES_TAX_LATER.has(currency) && !s.converted)),
    ],
    ["other_size", (s) => s.bottle_ml === null || s.bottle_ml === BOTTLE_ML],
  ];
  let left: readonly RawOffer[] = raw.sources;
  if (left.length === 0) return miss("no_source");
  for (const [reason, passes] of checks) {
    left = left.filter(passes);
    if (left.length === 0) return miss(reason);
  }

  const exact = left.filter((s) => s.vintage === year);
  if (exact.length > 0) {
    const found = pricesOn(exact, consulted);
    if (!found) return miss("price_spread");
    return {
      valuation: {
        lowCents: found.cents[0]!,
        highCents: found.cents.at(-1)!,
        currency,
        basis: clean(raw.basis, 300),
        sources: found.sources,
      },
      otherVintages: null,
      reason: null,
    };
  }

  const others = left.filter((s) => Number.isInteger(s.vintage) && s.vintage! > 1800);
  if (others.length === 0) return miss("vintage_not_stated");
  const found = pricesOn(others, consulted);
  if (!found) return miss("other_vintage");
  const years = found.offers.map((s) => s.vintage!);
  return miss("other_vintage", {
    cents: middleOf(found.cents),
    currency,
    fromYear: Math.min(...years),
    toYear: Math.max(...years),
    sources: found.sources,
  });
}

const DAY_MS = 86_400_000;
/** The first place on earth where a day begins is this much ahead of UTC. */
const FIRST_DAWN_MS = 14 * 3_600_000;

/**
 * From which day a new value may be looked up (the start of that day in UTC, so `formatDay` names it everywhere the
 * same), or null when that may happen now: VALUATION_INTERVAL_DAYS after the last value, and PRICE_MISS_WAIT_DAYS after a
 * lookup that found none, whichever is later. The wait itself is exact, never shorter: each lookup costs money. Only the
 * day it names is rounded, up: the first one that begins nowhere on earth before the wait is over. So whoever comes back
 * on that day finds the button, whatever their time zone, and often it is there a day earlier.
 */
export function nextValuationAt(
  lastValuedAt: string | null,
  now: Date,
  missedAt: string | null = null,
): string | null {
  const after = (at: string | null, days: number) =>
    at === null ? 0 : Date.parse(at) + days * DAY_MS;
  const next = Math.max(
    after(lastValuedAt, VALUATION_INTERVAL_DAYS),
    after(missedAt, PRICE_MISS_WAIT_DAYS),
  );
  if (next <= now.getTime()) return null;
  return new Date(Math.ceil((next + FIRST_DAWN_MS) / DAY_MS) * DAY_MS).toISOString();
}

export const midCents = (v: Pick<Valuation, "lowCents" | "highCents">) =>
  Math.round((v.lowCents + v.highCents) / 2);

export interface VintageInsightView {
  /** False until the database step for this has been taken. */
  ready: boolean;
  insight: {
    output: InsightOutput;
    model: string;
    generatedAt: string;
    /** The language its text is in, when that is clear (./profile-language). Absent from an older server. */
    language?: Locale | null;
    /**
     * It is in another language than the person's, and can be written again in this one: only when they ask, as any
     * profile (`WriteProfileSchema`). Null or absent: it cannot, or need not be.
     */
    rewriteIn?: Locale | null;
    /**
     * False: only this answer has it. It was written for the person who asked, and could not be kept: the wine was merged,
     * deleted or got another producer meanwhile, or the profile that is there may not be replaced. Absent: it is kept.
     */
    kept?: false;
  } | null;
  /** The household's own value per bottle, which counts for more than any estimate. */
  myValueCents: number | null;
  currency: string;
  /** False until the database step for value history has been taken. */
  valuationsReady: boolean;
  /** The latest value with its sources, if one was ever looked up. */
  valuation: Valuation | null;
  /** Every value looked up so far, oldest first (the middle of each range); without those of an unsure size. */
  valueHistory: Array<{ cents: number; valuedAt: string }>;
  /** From which day a new value may be looked up (its start in UTC); null when that may happen now. */
  nextValuationAt: string | null;
  /**
   * The latest lookup, when it found no price for the wine as it is now. Absent from a server of before this existed.
   */
  priceMiss?: PriceMiss | null;
}

/**
 * A look-up of the value. `automatic`: a client does it by itself, nobody tapped; the server then waits after any
 * look-up without a price. Without it, also from a client of before this existed, it is a person's own tap.
 */
export const LookUpValueSchema = z.object({ automatic: z.boolean().default(false) });
export type LookUpValue = z.input<typeof LookUpValueSchema>;

/**
 * Asking for a profile. `rewriteIn`: the person tapped "write it in this language" at a profile that is in another one.
 * Without it (every other ask, and every older client) a profile that is there is never replaced for its language.
 */
export const WriteProfileSchema = z.object({ rewriteIn: z.enum(LOCALES).optional() });
export type WriteProfile = z.infer<typeof WriteProfileSchema>;

/**
 * The language to name at a profile ("Written in Dutch"), when it is another one than the person reads in; else null.
 */
export const foreignProfile = (
  view: Pick<VintageInsightView, "insight">,
  locale: string,
): Locale | null => {
  const written = view.insight?.language ?? null;
  return written !== null && written !== pickLocale([locale]) ? written : null;
};

export const SaveMyValueSchema = z.object({
  myValueCents: z.number().int().min(0).max(MAX_PRICE_CENTS).nullable(),
});
export type SaveMyValue = z.infer<typeof SaveMyValueSchema>;

/**
 * The value to show: your own if you gave one, else the middle of the AI's range. One that may be another bottle size's
 * (`valueSizeUnsure`) is shown with that said, and is in no total or history.
 */
export function currentValueCents(
  view: Pick<VintageInsightView, "insight" | "myValueCents"> & {
    valuation?: Valuation | null | undefined;
  },
): number | null {
  if (view.myValueCents !== null) return view.myValueCents;
  if (view.valuation) return midCents(view.valuation);
  const v = view.insight?.output.value;
  return v ? midCents(v) : null;
}

/**
 * The currency `currentValueCents` is in, never relabelled: the household's for its own value (which has none of its
 * own), else that of the looked-up value or of the AI's value it comes from. The words around it (`valueWordsOf`) come
 * from the same value and are in it too.
 */
export function currentValueCurrency(
  view: Pick<VintageInsightView, "insight" | "myValueCents" | "currency"> & {
    valuation?: Valuation | null | undefined;
  },
): string {
  if (view.myValueCents !== null) return view.currency;
  if (view.valuation) return view.valuation.currency;
  return view.insight?.output.value?.currency ?? view.currency;
}

/** The four scales of a profile's taste, in the order a page shows them. */
export const PROFILE_SCALES = ["body", "tannin", "sweetness", "acidity"] as const;

/**
 * What asking the AI again would do for the stored profile, as the page words it (`insights.<action>` and its hint):
 * null when there is no profile, or when it is final and asking again would change nothing.
 */
export function profileAction(
  view: Pick<VintageInsightView, "insight">,
  now: Date = new Date(),
): "complete" | "refresh" | "research" | null {
  if (!view.insight) return null;
  const upgrade = profileUpgrade(view.insight.output, view.insight.generatedAt, now);
  if (upgrade === "none") return null;
  return upgrade === "fill" ? "complete" : upgrade === "replace" ? "refresh" : "research";
}

/** What the value shown rests on, in the same order of trust as `currentValueCents` picks it; null without one. */
export type ValueBasis = "own" | "market" | "offer" | "auction" | "ai";
export function valueBasisOf(view: VintageInsightView): ValueBasis | null {
  if (view.myValueCents !== null) return "own";
  if (view.valuation) {
    const { sources } = view.valuation;
    if (sources.length > 0 && sources.every((s) => s.auction)) return "auction";
    return valuationKind(view.valuation) === "market" ? "market" : "offer";
  }
  return view.insight?.output.value ? "ai" : null;
}

/**
 * No page behind this value states the bottle size, so it may be a half bottle's, a magnum's or a case's. Such a value is
 * shown on the wine's page with that said, and nowhere else: no total, value over time or history counts it, and it does
 * not make a new look-up wait. (A value from before pages were kept has none, and is not meant.)
 */
export const sizeUnsure = (sources: readonly ValuationSource[]): boolean =>
  sources.length > 0 && sources.every((s) => s.sizeUnknown);

/** The value shown is such a one: said at the amount itself. */
export function valueSizeUnsure(
  view: Pick<VintageInsightView, "myValueCents" | "valuation">,
): boolean {
  return view.myValueCents === null && sizeUnsure(view.valuation?.sources ?? []);
}

/** The sentence under the value (`insights.<key>`) and its amounts; null without a value. */
export type ValueWords =
  | { key: "valueMine" }
  | { key: "valueSingleOffer" | "valueAuctionOffer"; priceCents: number }
  | {
      key: "valueRangeSourced" | "valueSingleShop" | "valueAuctionRange" | "valueRange";
      lowCents: number;
      highCents: number;
    };
export function valueWordsOf(view: VintageInsightView): ValueWords | null {
  const basis = valueBasisOf(view);
  if (basis === "own") return { key: "valueMine" };
  const range = view.valuation ?? view.insight?.output.value;
  if (!basis || !range) return null;
  const { lowCents, highCents } = range;
  if (basis === "market") return { key: "valueRangeSourced", lowCents, highCents };
  if (basis === "ai") return { key: "valueRange", lowCents, highCents };
  const auction = basis === "auction";
  return lowCents === highCents
    ? { key: auction ? "valueAuctionOffer" : "valueSingleOffer", priceCents: lowCents }
    : { key: auction ? "valueAuctionRange" : "valueSingleShop", lowCents, highCents };
}

/** The household's own value as its form starts with it: "24,50" in Dutch, "" for none. */
export const myValueText = (cents: number | null, locale: string): string =>
  cents === null ? "" : (cents / 100).toFixed(2).replace(".", locale === "nl" ? "," : ".");
