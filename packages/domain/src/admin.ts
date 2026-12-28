import { z } from "zod";

/**
 * THE INTERNAL ADMIN DASHBOARD: who may see it, and the shapes of what it reads. Read-only. The numbers come from
 * the database functions in 20261026000018_admin_dashboard.sql and platform_metrics(); definitions in
 * docs/METRICS.md.
 */

// ---- Who is an admin -------------------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The admins, from CELLR_ADMIN_USER_IDS: Supabase Auth user ids, comma-separated. Fails closed: unset, empty, or
 * any entry that is not a user id makes the whole list empty (a typo must never quietly admit someone or leave a
 * half-meant list in force).
 */
export function parseAdminAllowlist(raw: string | null | undefined): ReadonlySet<string> {
  if (!raw || raw.trim() === "") return new Set();
  const ids = raw.split(",").map((s) => s.trim().toLowerCase());
  if (ids.length > 50 || ids.some((id) => !UUID.test(id))) return new Set();
  return new Set(ids);
}

export function isAdminUser(userId: string | null | undefined, allowlist: ReadonlySet<string>) {
  return (
    typeof userId === "string" &&
    UUID.test(userId.toLowerCase()) &&
    allowlist.has(userId.toLowerCase())
  );
}

export const isUserId = (value: string) => UUID.test(value.toLowerCase());

// ---- What a page asks for ----------------------------------------------------------------------------------------

export const ADMIN_RANGES = [7, 30, 90] as const;
export type AdminRange = (typeof ADMIN_RANGES)[number];

/** A range from the address bar; anything else is the 30-day default. */
export function parseAdminRange(
  value: string | string[] | undefined,
  fallback: AdminRange = 30,
): AdminRange {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return (ADMIN_RANGES as readonly number[]).includes(n) ? (n as AdminRange) : fallback;
}

export const ADMIN_PAGE_SIZE = 25;

/** A 1-based page from the address bar, clamped to something sane. */
export function parseAdminPage(value: string | string[] | undefined): number {
  const n = Math.floor(Number(Array.isArray(value) ? value[0] : value));
  return Number.isFinite(n) && n >= 1 && n <= 10_000 ? n : 1;
}

// ---- Users -------------------------------------------------------------------------------------------------------

export const AdminUserRowSchema = z.object({
  user_id: z.string(),
  display_name: z.string().nullable(),
  created_at: z.string(),
  last_active_at: z.string().nullable(),
  onboarded: z.boolean(),
  activated: z.boolean(),
  households: z.number(),
  bottles_added: z.number(),
  total: z.number(),
});
export type AdminUserRow = z.infer<typeof AdminUserRowSchema>;

export const AdminUserSummarySchema = z.object({
  user_id: z.string(),
  display_name: z.string().nullable(),
  created_at: z.string(),
  last_sign_in_at: z.string().nullable(),
  households: z.number(),
  bottles_added: z.number(),
  bottles_opened: z.number(),
  ratings: z.number(),
  ai_30d: z.array(
    z.object({
      task: z.string(),
      calls: z.number(),
      ok: z.number(),
      known_cost_usd_micro: z.number(),
      unknown_cost_calls: z.number(),
    }),
  ),
  events_30d: z.record(z.string(), z.number()),
});
export type AdminUserSummary = z.infer<typeof AdminUserSummarySchema>;

// ---- AI & costs --------------------------------------------------------------------------------------------------

const Count = z.coerce.number();
const Split = z.object({
  key: z.string(),
  calls: Count,
  ok: Count,
  known_cost: Count,
  unknown_calls: Count,
  web_searches: Count,
  tokens_in: Count,
  tokens_out: Count,
});

export const AdminAiCostsSchema = z.object({
  from: z.string(),
  to: z.string(),
  totals: z.object({
    calls: Count,
    ok: Count,
    failed: Count,
    timeout: Count,
    rate_limited: Count,
    blocked: Count,
    known_cost: Count,
    unknown_calls: Count,
    unknown_held: Count,
    tokens_in: Count,
    tokens_cached_in: Count,
    tokens_out: Count,
    web_searches: Count,
    avg_latency_ms: Count.nullable(),
  }),
  by_day: z.array(
    z.object({ day: z.string(), calls: Count, known_cost: Count, unknown_calls: Count }),
  ),
  by_task: z.array(Split),
  by_model: z.array(Split),
});
export type AdminAiCosts = z.infer<typeof AdminAiCostsSchema>;

export const AdminBudgetStatusSchema = z.object({
  recorded_day: Count,
  recorded_month: Count,
  holds_day: Count,
  holds_month: Count,
  holds_open: Count,
});
export type AdminBudgetStatus = z.infer<typeof AdminBudgetStatusSchema>;

/** Scans the recognition cache answered (hit, no vision call) or did not (miss) in a window. */
export const AdminRecognitionCacheSchema = z.object({ hits: Count, misses: Count });
export type AdminRecognitionCache = z.infer<typeof AdminRecognitionCacheSchema>;

/**
 * Hits are vision calls avoided (each hit is a scan that did not ask the model). The hit rate is over scans that
 * looked in the cache; null with no such scans yet.
 */
export const summarizeRecognitionCache = (c: AdminRecognitionCache) => ({
  hits: c.hits,
  misses: c.misses,
  visionCallsAvoided: c.hits,
  hitRate: shareOf(c.hits, c.hits + c.misses),
});

const Ms = Count.nullable();

/** What people did with a proposal made without the model, judged from the bottles saved with that photo. */
const RecognitionOutcomes = z.object({
  accepted: Count,
  yearChanged: Count,
  yearFilled: Count,
  differentWine: Count,
  unsaved: Count,
});

/**
 * Database-first recognition (Sprint S), from the scan photos of a window: which path answered, how long the phone's
 * OCR and the server's lookup took, what the vision reads of label photos measured in the same window, and what
 * people did with text matches (derived from their bottles now). Counts and timings only.
 */
export const AdminRecognitionPathsSchema = z.object({
  scans: Count,
  cacheHits: Count,
  textAttempts: Count,
  textHits: Count,
  textMisses: Count,
  noText: Count,
  textHitsWithYear: Count,
  ocrMs: z.object({ hit: Ms, miss: Ms, cacheHit: Ms.default(null), p50: Ms, p90: Ms }),
  lookupMs: z.object({ avg: Ms, p90: Ms }),
  vision: z.object({
    calls: Count,
    avgMs: Ms,
    p90Ms: Ms,
    costedCalls: Count,
    avgCostUsdMicro: Ms,
  }),
  outcomes: RecognitionOutcomes,
  // 20261213000063 (the record path and the app's photo-to-proposal times); zero / empty before it
  recordHits: Count.default(0),
  recordHitsWithYear: Count.default(0),
  recordOutcomes: RecognitionOutcomes.default({
    accepted: 0,
    yearChanged: 0,
    yearFilled: 0,
    differentWine: 0,
    unsaved: 0,
  }),
  endToEnd: z
    .object({
      readings: Count,
      timed: Count,
      avgMs: Ms,
      p50Ms: Ms,
      p90Ms: Ms,
      p95Ms: Ms,
      ocrAvgMs: Ms,
      requestAvgMs: Ms,
      byPath: z.partialRecord(
        z.enum(["photo_cache", "label_text", "label_record", "vision", "unknown", "other"]),
        z.object({ n: Count, p50Ms: Ms, p90Ms: Ms }),
      ),
    })
    .nullable()
    .default(null),
});
export type AdminRecognitionPaths = z.infer<typeof AdminRecognitionPathsSchema>;

/**
 * Only measured figures. Vision calls avoided = photo-cache hits + label-text hits (a CELLR wine) + record hits (a
 * source's record, 20261213000063). The saving is those calls times the measured average known cost of a label read in
 * the same window (null without one): an ESTIMATE, labelled so. The actual cost is the MEASURED known cost of the label
 * reads that were made (costed calls times their average). Rates are null without a denominator. A proposal "saved" =
 * bottles were added with that photo.
 */
export const summarizeRecognitionPaths = (p: AdminRecognitionPaths) => {
  const avoided = p.cacheHits + p.textHits + p.recordHits;
  const saved =
    p.outcomes.accepted + p.outcomes.yearChanged + p.outcomes.yearFilled + p.outcomes.differentWine;
  const r = p.recordOutcomes;
  const recordSaved = r.accepted + r.yearChanged + r.yearFilled + r.differentWine;
  const readByModel = Math.max(0, p.scans - avoided);
  return {
    ...p,
    visionCallsAvoided: avoided,
    readByModel,
    fallbackRate: shareOf(readByModel, p.scans),
    textHitRate: shareOf(p.textHits, p.textAttempts),
    recordHitRate: shareOf(p.recordHits, p.textAttempts),
    estimatedSavingsUsdMicro:
      p.vision.avgCostUsdMicro === null ? null : Math.round(avoided * p.vision.avgCostUsdMicro),
    measuredVisionCostUsdMicro:
      p.vision.avgCostUsdMicro === null
        ? null
        : Math.round(p.vision.costedCalls * p.vision.avgCostUsdMicro),
    savedMatches: saved,
    rejectionRate: shareOf(p.outcomes.differentWine, saved),
    yearCorrectionRate: shareOf(p.outcomes.yearChanged, saved),
    recordSaved,
    recordRejectionRate: shareOf(r.differentWine, recordSaved),
    recordYearCorrectionRate: shareOf(r.yearChanged, recordSaved),
  };
};

export type RecognitionPathsSummary = ReturnType<typeof summarizeRecognitionPaths>;

/**
 * This period against the one before it, of the same length (the "before / after" of a change such as switching the
 * record path on). Only figures both periods measured; a share is compared in percentage points.
 */
export const compareRecognitionPeriods = (
  now: RecognitionPathsSummary,
  before: RecognitionPathsSummary | null,
) => {
  if (!before) return null;
  const delta = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
  return {
    scans: { now: now.scans, before: before.scans },
    fallbackRate: {
      now: now.fallbackRate,
      before: before.fallbackRate,
      delta: delta(now.fallbackRate, before.fallbackRate),
    },
    p50Ms: {
      now: now.endToEnd?.p50Ms ?? null,
      before: before.endToEnd?.p50Ms ?? null,
      delta: delta(now.endToEnd?.p50Ms ?? null, before.endToEnd?.p50Ms ?? null),
    },
    p90Ms: {
      now: now.endToEnd?.p90Ms ?? null,
      before: before.endToEnd?.p90Ms ?? null,
      delta: delta(now.endToEnd?.p90Ms ?? null, before.endToEnd?.p90Ms ?? null),
    },
    rejectionRate: {
      now: now.rejectionRate,
      before: before.rejectionRate,
      delta: delta(now.rejectionRate, before.rejectionRate),
    },
  };
};

/** Wine profiles reused from the shared cache (hit) or researched after looking (miss), plus the shared store. */
export const AdminSharedProfilesSchema = z.object({
  hits: Count,
  misses: Count,
  profiles: Count,
  review_due: Count,
});
export type AdminSharedProfiles = z.infer<typeof AdminSharedProfilesSchema>;

/**
 * Hits are paid research calls avoided. The hit rate is over shareable wines that looked (a household's own
 * provisional wines never look, so they are in neither figure). `researchCalls`: wine_insight calls actually made.
 */
export const summarizeSharedProfiles = (s: AdminSharedProfiles, researchCalls: number | null) => ({
  hits: s.hits,
  misses: s.misses,
  researchCallsAvoided: s.hits,
  hitRate: shareOf(s.hits, s.hits + s.misses),
  sharedProfiles: s.profiles,
  reviewDue: s.review_due,
  researchCalls,
});

/** The shared catalogue: its size, and bottles added on catalogue wines vs the households' own wines. */
export const AdminCatalogSchema = z.object({
  producers: Count,
  wines: Count,
  vintages: Count,
  aliases: Count,
  bottles_catalog: Count,
  bottles_private: Count,
  private_wines_created: Count,
});
export type AdminCatalog = z.infer<typeof AdminCatalogSchema>;

/** The share of bottles added in the window that point at a catalogue wine (null with none added). */
export const catalogShare = (c: AdminCatalog) =>
  shareOf(c.bottles_catalog, c.bottles_catalog + c.bottles_private);

/** USD per web search call (10 USD per 1 000), the part of a search's price that can be told apart. */
export const WEB_SEARCH_FEE_USD_MICRO = 10_000;

/** A share, or null ("insufficient data") when there is nothing to divide by. */
export const shareOf = (part: number, whole: number): number | null =>
  whole > 0 ? part / whole : null;

/**
 * The headline figures of a cost window. Rates are over calls that reached the provider (blocked calls never
 * did). The known cost is an estimate from the price list, not an invoice; unknown-cost calls are reported
 * apart and never as free. Search fees are the per-call part only (search content tokens are inside tokens_in).
 */
export function summarizeAiCosts(c: AdminAiCosts) {
  const t = c.totals;
  const sent = t.calls - t.blocked;
  return {
    calls: t.calls,
    sent,
    blocked: t.blocked,
    successRate: shareOf(t.ok, sent),
    failureRate: shareOf(t.failed + t.rate_limited, sent),
    timeoutRate: shareOf(t.timeout, sent),
    knownCostUsdMicro: t.known_cost,
    unknownCostCalls: t.unknown_calls,
    unknownHeldUsdMicro: t.unknown_held,
    searchFeesUsdMicro: t.web_searches * WEB_SEARCH_FEE_USD_MICRO,
    webSearches: t.web_searches,
    tokensIn: t.tokens_in,
    tokensCachedIn: t.tokens_cached_in,
    tokensOut: t.tokens_out,
    avgLatencyMs: t.avg_latency_ms,
  };
}

/**
 * The platform budget against its limits, as ai_budget_hold() counts it: recorded usage plus outstanding holds.
 * A limit of null means none is configured; the share is then null.
 */
export function budgetUse(
  status: AdminBudgetStatus,
  limits: { daily: number | null; monthly: number | null },
) {
  const day = status.recorded_day + status.holds_day;
  const month = status.recorded_month + status.holds_month;
  return {
    day: {
      recorded: status.recorded_day,
      held: status.holds_day,
      total: day,
      limit: limits.daily,
      share: limits.daily ? day / limits.daily : null,
    },
    month: {
      recorded: status.recorded_month,
      held: status.holds_month,
      total: month,
      limit: limits.monthly,
      share: limits.monthly ? month / limits.monthly : null,
    },
    openHolds: status.holds_open,
  };
}

// ---- Watching an open sign-up ------------------------------------------------------------------------------------

/** public.admin_sign_up_watch() (migration 0092): numbers only. */
export const AdminSignUpWatchSchema = z.object({
  accounts_1h: Count,
  accounts_24h: Count,
  /** The seven days before those 24 hours. */
  accounts_week_before: Count,
  unfinished: Count,
  codes_1h: Count,
  codes_24h: Count,
  refused_24h: Count,
  /** The most codes asked for in one hour of those 24 for one address, never which address. */
  code_address_hour: Count,
  /** The most one person used of the AI today, in micro-USD. */
  ai_person_day: Count,
  /** What accounts that are gone by now had used of the AI this month, in micro-USD. */
  ai_deleted_month: Count,
  /** False until the clean-up job has run once: nothing is counted yet, so the numbers of codes say nothing. */
  counting: z.boolean(),
  /** Holds in somebody's name more than a day old: a call whose usage or whose release was not written. */
  holds_unsettled: Count,
  /** Calls that were paid for and whose hold was not there: how many, and what they cost. In no day or month. */
  ai_no_hold: Count,
  ai_no_hold_usd: Count,
});
export type AdminSignUpWatch = z.infer<typeof AdminSignUpWatchSchema>;

/**
 * When /admin warns. The code thresholds sit just under what the free e-mail plan sends (100 a day) and the hour's limit
 * docs/SETUP.md suggests (30): the app's own codes are not counted, so a warning comes early rather than late.
 */
export const WATCH = {
  accountsHour: 10,
  accountsDay: 20,
  /** ...and at least this many times the daily average of the week before. */
  accountsTimesUsual: 3,
  codesHour: 20,
  codesDay: 70,
  /** For one address in one hour. It is refused at 100 (migration 0092); somebody who mistypes asks for two or three. */
  codesAddressHour: 25,
  refusedDay: 25,
  budgetShare: 0.8,
} as const;

export type WatchWarning =
  | { kind: "accounts"; hour: number; day: number; usual: number }
  | { kind: "codes"; hour: number; day: number }
  | { kind: "address"; hour: number }
  | { kind: "refused"; day: number }
  | { kind: "budget"; period: "day" | "month"; share: number }
  | { kind: "budget-unset" }
  | { kind: "not-counting" };

/** The AI spending warnings alone: they need only the budget, not the sign-up counts. */
export function budgetWarnings(
  budget: ReturnType<typeof budgetUse> | null,
  ai: boolean,
): WatchWarning[] {
  const warnings: WatchWarning[] = [];
  if (!budget || !ai) return warnings;
  if (budget.day.limit === null && budget.month.limit === null)
    warnings.push({ kind: "budget-unset" });
  for (const period of ["day", "month"] as const) {
    const share = budget[period].share;
    if (share !== null && share >= WATCH.budgetShare)
      warnings.push({ kind: "budget", period, share });
  }
  return warnings;
}

/**
 * What the admin should look at now: AI spending first, then codes, accounts and refusals. `budget` null:
 * it could not be read, which its own page says. `ai` false: no AI is configured, so there is nothing to bound.
 */
export function watchWarnings(
  watch: AdminSignUpWatch,
  budget: ReturnType<typeof budgetUse> | null,
  ai: boolean,
): WatchWarning[] {
  const warnings: WatchWarning[] = budgetWarnings(budget, ai);
  if (!watch.counting) warnings.push({ kind: "not-counting" });
  if (watch.codes_1h >= WATCH.codesHour || watch.codes_24h >= WATCH.codesDay)
    warnings.push({ kind: "codes", hour: watch.codes_1h, day: watch.codes_24h });
  if (watch.code_address_hour >= WATCH.codesAddressHour)
    warnings.push({ kind: "address", hour: watch.code_address_hour });
  const usual = watch.accounts_week_before / 7;
  if (
    watch.accounts_1h >= WATCH.accountsHour ||
    (watch.accounts_24h >= WATCH.accountsDay &&
      watch.accounts_24h >= usual * WATCH.accountsTimesUsual)
  )
    warnings.push({
      kind: "accounts",
      hour: watch.accounts_1h,
      day: watch.accounts_24h,
      usual: Math.round(usual),
    });
  if (watch.refused_24h >= WATCH.refusedDay)
    warnings.push({ kind: "refused", day: watch.refused_24h });
  return warnings;
}

/** A warning as a health reason code (`HEALTH_REASON`: lower case, digits and underscores only). */
const WATCH_REASON = {
  accounts: "accounts_burst",
  codes: "codes_burst",
  address: "codes_one_address",
  refused: "refusals",
  "budget-unset": "budget_unset",
  "not-counting": "not_counting",
} as const satisfies Record<Exclude<WatchWarning["kind"], "budget">, string>;

const reasonOfWarning = (w: WatchWarning): string =>
  w.kind === "budget" ? `budget_${w.period}` : WATCH_REASON[w.kind];

/**
 * Which outside alert carries a warning (docs/sprints/system-health/OPERATIONS.md §3). `activity` (monitor E): what
 * comes and goes within hours: accounts, codes and refusals, so that a new wave always raises a new alert. `budget`
 * (monitor F): all AI spending, the day's and the month's, and a missing budget. The day's spending can stay over its
 * mark until the UTC day ends, almost 24 hours: in E it would keep E failing and hide a later sign-up burst.
 */
export type WatchPart = "activity" | "budget";

export const watchPartOf = (w: WatchWarning): WatchPart =>
  w.kind === "budget-unset" || w.kind === "budget" ? "budget" : "activity";

/**
 * One part of the warnings as one health measurement, for the health round's `watch.activity` and `watch.budget`
 * probes. Every warning of the part fails it, except "not counting yet" (codes cannot be judged before the first
 * clean-up): degraded. The reason is the part's first warning, in the order /admin shows them (AI spending first).
 *
 * `budget`: "read", "unread" (an AI is configured but its spending could not be read) or "no-ai". For the budget
 * part, unread is unknown, never healthy, so an alert on spending is not cleared by a failed read. The activity part
 * does not judge spending, so it does not depend on that read.
 */
export function classifyWatch(
  warnings: readonly WatchWarning[],
  part: WatchPart,
  budget: "read" | "unread" | "no-ai",
): { status: "healthy" | "degraded" | "failed" | "unknown"; reason: string } {
  const mine = warnings.filter((w) => watchPartOf(w) === part);
  const alarm = mine.find((w) => w.kind !== "not-counting");
  if (alarm) return { status: "failed", reason: reasonOfWarning(alarm) };
  if (part === "budget" && budget === "unread")
    return { status: "unknown", reason: "budget_unreadable" };
  if (mine.length > 0) return { status: "degraded", reason: reasonOfWarning(mine[0]!) };
  return { status: "healthy", reason: "ok" };
}

// ---- Activity ----------------------------------------------------------------------------------------------------

export const AdminActivityDaySchema = z.object({
  day: z.string(),
  signups: Count,
  active: Count,
  scans: Count,
  extraction_ok: Count,
  extraction_failed: Count,
  sommelier: Count,
  insights: Count,
  valuations: Count,
  tonight: Count,
  cellar_3d: Count,
  bottles_added: Count,
});
export const AdminActivitySchema = z.array(AdminActivityDaySchema);
export type AdminActivityDay = z.infer<typeof AdminActivityDaySchema>;

/** Totals over the series, and the AI extraction success rate (valid structured output, not recognition). */
export function sumActivity(days: readonly AdminActivityDay[]) {
  const sum = (k: keyof Omit<AdminActivityDay, "day">) => days.reduce((s, d) => s + d[k], 0);
  const ok = sum("extraction_ok");
  const failed = sum("extraction_failed");
  return {
    signups: sum("signups"),
    scans: sum("scans"),
    extractionSuccess: shareOf(ok, ok + failed),
    sommelier: sum("sommelier"),
    insights: sum("insights"),
    valuations: sum("valuations"),
    tonight: sum("tonight"),
    cellar3d: sum("cellar_3d"),
    bottlesAdded: sum("bottles_added"),
    peakActive: Math.max(0, ...days.map((d) => d.active)),
  };
}

// ---- Per-person rate limits (Scanner 2.0 rate limit improvement) ---------------------------------------------

/**
 * How much of each limit was used in a window, from `admin_rate_limit_usage` (migration 0080): calls, the people who
 * made them, and the most any one person made. Counts only: no user ids. Buckets carry the database's `app:` prefix.
 */
export const AdminRateLimitUsageSchema = z.array(
  z.object({ bucket: z.string(), calls: Count, people: Count, busiest: Count }),
);
export type AdminRateLimitUsage = z.infer<typeof AdminRateLimitUsageSchema>;

/** One per-person limit as the app enforces it, and where its number comes from. */
export interface RateLimitSetting {
  bucket: string;
  /** Who it applies to when that differs per plan (the scan allowance); left out when it is the same for all. */
  plan?: "free" | "premium";
  limit: number;
  windowSeconds: number;
  /** "code": fixed in the app; or the name of the environment variable that set it (never its value). */
  source: string;
}

export interface RateLimitRow extends RateLimitSetting {
  /** Usage in the window it was measured over; null when that window is not the limit's own (it would mislead). */
  calls: number | null;
  people: number | null;
  busiest: number | null;
  /** The busiest person's share of the limit (0–1, may pass 1 only in a race), null like the usage. */
  busiestShare: number | null;
}

/**
 * Each limit with its use. Usage is shown only for limits whose window equals the measured one (an hourly count
 * against a per-minute limit says nothing), and a limit nobody touched reads as zero, not as unknown.
 */
export function summarizeRateLimits(
  settings: ReadonlyArray<RateLimitSetting>,
  usage: AdminRateLimitUsage | null,
  measuredSeconds: number,
): RateLimitRow[] {
  const byBucket = new Map((usage ?? []).map((u) => [u.bucket.replace(/^app:/, ""), u]));
  return settings.map((s) => {
    if (usage === null || s.windowSeconds !== measuredSeconds)
      return { ...s, calls: null, people: null, busiest: null, busiestShare: null };
    const u = byBucket.get(s.bucket);
    const busiest = u?.busiest ?? 0;
    return {
      ...s,
      calls: u?.calls ?? 0,
      people: u?.people ?? 0,
      busiest,
      busiestShare: s.limit > 0 ? busiest / s.limit : null,
    };
  });
}
