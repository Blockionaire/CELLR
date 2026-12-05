import { z } from "zod";
import type { AddBottlesResult } from "./cellar";
import type { ScanResult } from "./scan";

/**
 * Scanner 2.0: who may scan how, and how much. Pure rules; the server (apps/web/src/server/scan-sessions) and the
 * database (migration 20261210000060) apply the same ones, and the screens only read the answer (`ScanAccess`).
 *
 * Three ways to scan:
 *   single   one photo, one wine. Open to everyone, bounded by the scan allowance below.
 *   batch    up to 20 photos in one go ("Bulk Scan" on the screen). The entitlement boundary: a deployment decides
 *            with its bulk policy whether everyone may use it or only Premium households.
 *   smart    planned (Mega Sprint B). Never available here: the answer always says so.
 *
 * No price or plan is sold anywhere in this code. A household is `free` unless someone with database access marked
 * it `premium`, and the policy ships as `open`, which changes nothing for anyone.
 */
export const SCAN_MODES = ["single", "batch", "smart"] as const;
export type ScanMode = (typeof SCAN_MODES)[number];

export const SCAN_PLANS = ["free", "premium"] as const;
export type ScanPlan = (typeof SCAN_PLANS)[number];

/** `open`: batch scanning for everyone (today's behaviour). `premium`: for Premium, plus an intro allowance. */
export const BULK_POLICIES = ["open", "premium"] as const;
export type BulkPolicy = (typeof BULK_POLICIES)[number];

/** The most photos a batch holds at a time on the screen. */
export const SCAN_BATCH_LIMIT = 20;

/**
 * Photos a person may take out of a batch and take again. A photo that was removed or retaken still counts on the
 * server (it was uploaded, and perhaps read), so the server bounds a session at SCAN_BATCH_LIMIT + SCAN_BATCH_RETAKES
 * different photos: 20 in the tray and up to 10 replaced along the way. The 31st different photo is refused,
 * whatever the screen does.
 */
export const SCAN_BATCH_RETAKES = 10;

/** The most different photos one session takes on the server (30). */
export const SCAN_SESSION_PHOTOS = SCAN_BATCH_LIMIT + SCAN_BATCH_RETAKES;

/** Why a batch cannot be started: the plan does not include it, or the server cannot check right now. */
export type BulkRefusal = "premium_required" | "unavailable";

/** What the signed-in person's household may do with the scanner (GET /api/v1/scan-sessions/access). */
export interface ScanAccess {
  plan: ScanPlan;
  bulk: {
    allowed: boolean;
    reason: null | BulkRefusal;
    /**
     * How many free batches a household without Premium still has, where the deployment gives an intro allowance.
     * Null when it does not apply: batch scanning is open to everyone, or the household has Premium.
     */
    introLeft: number | null;
  };
  /** Planned, never available in this version. */
  smart: { allowed: false; reason: "not_available" };
  batchLimit: typeof SCAN_BATCH_LIMIT;
}

/** The most intro batches a deployment can give: a typo in the setting must not hand out batches without end. */
export const MAX_INTRO_BATCHES = 100;

const count = (value: number, max: number) =>
  Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(value))) : 0;

/**
 * The rule. Policy `open`: everyone may. Policy `premium`: Premium may; a free household may while it has started
 * fewer batches than the intro allowance; after that it needs Premium. The database function
 * `scan_session_start` decides the same way when a batch is really started (and counts it); this answer is what the
 * screen shows beforehand.
 */
export function scanAccessOf(input: {
  plan: ScanPlan;
  policy: BulkPolicy;
  /** Free batches for a household without Premium (policy `premium` only). */
  introAllowance: number;
  /** Batches this household started on its intro allowance so far. */
  batchesStarted: number;
}): ScanAccess {
  const base = {
    plan: input.plan,
    smart: { allowed: false, reason: "not_available" },
    batchLimit: SCAN_BATCH_LIMIT,
  } as const;
  if (input.policy === "open" || input.plan === "premium")
    return { ...base, bulk: { allowed: true, reason: null, introLeft: null } };
  const introLeft = Math.max(
    0,
    count(input.introAllowance, MAX_INTRO_BATCHES) - count(input.batchesStarted, 1_000_000),
  );
  return introLeft > 0
    ? { ...base, bulk: { allowed: true, reason: null, introLeft } }
    : { ...base, bulk: { allowed: false, reason: "premium_required", introLeft: 0 } };
}

/** What to answer when the plan cannot be read: under `open` nothing depends on it, under `premium` nobody may. */
export function scanAccessUnknown(policy: BulkPolicy): ScanAccess {
  if (policy === "open")
    return scanAccessOf({ plan: "free", policy, introAllowance: 0, batchesStarted: 0 });
  return {
    plan: "free",
    bulk: { allowed: false, reason: "unavailable", introLeft: null },
    smart: { allowed: false, reason: "not_available" },
    batchLimit: SCAN_BATCH_LIMIT,
  };
}

// ---- The scan allowance: paid label readings per person, per window ------------------------------------------

export interface ScanAllowance {
  /** Paid readings (a vision model call) per window. Cache and label-text answers cost none. */
  limit: number;
  windowSeconds: number;
}

/**
 * The default allowance, for both plans: 200 readings an hour. This is a technical safety limit (a person
 * digitising a whole cellar is fine, a script is not), not a commercial plan limit: a deployment may still give a
 * plan its own number (`CELLR_SCAN_ALLOWANCE_*`), and the daily and monthly AI budget bound the platform as a whole.
 */
export const DEFAULT_SCAN_ALLOWANCE: ScanAllowance = Object.freeze({
  limit: 200,
  windowSeconds: 3600,
});

/** A configured allowance stays between these: never zero by accident, never without a ceiling. */
export const SCAN_ALLOWANCE_BOUNDS = Object.freeze({ min: 1, max: 500 });

/** Per plan, the readings per hour a deployment configured; a plan left out keeps the default. */
export type ScanAllowanceOverrides = Partial<Record<ScanPlan, number>>;

/**
 * Reads a configured number of readings per hour. Empty or nonsense (a word, a fraction, zero, a negative number)
 * means "not configured" (undefined, so the default applies); a real number is kept within the bounds. There is no
 * value that means "unlimited".
 */
export function parseScanAllowance(value: string | undefined | null): number | undefined {
  const text = (value ?? "").trim();
  if (!/^\d{1,9}$/.test(text)) return undefined;
  const n = Number(text);
  if (n < 1) return undefined;
  return Math.min(SCAN_ALLOWANCE_BOUNDS.max, Math.max(SCAN_ALLOWANCE_BOUNDS.min, n));
}

/** Reads a configured intro allowance (free batches): a whole number from 0 to the maximum; anything else is 0. */
export function parseIntroBatches(value: string | undefined | null): number {
  const text = (value ?? "").trim();
  if (!/^\d{1,9}$/.test(text)) return 0;
  return Math.min(MAX_INTRO_BATCHES, Number(text));
}

/** How many paid readings this plan gets per window. An override that is not a sane number is ignored. */
export function scanAllowanceOf(
  plan: ScanPlan,
  overrides: ScanAllowanceOverrides = {},
): ScanAllowance {
  const configured = overrides[plan];
  if (
    typeof configured !== "number" ||
    !Number.isInteger(configured) ||
    configured < SCAN_ALLOWANCE_BOUNDS.min
  )
    return DEFAULT_SCAN_ALLOWANCE;
  return {
    limit: Math.min(SCAN_ALLOWANCE_BOUNDS.max, configured),
    windowSeconds: DEFAULT_SCAN_ALLOWANCE.windowSeconds,
  };
}

// ---- A batch on the server: the scan session -----------------------------------------------------------------

/** Which step answered a photo: the paid model, the recognition cache, the label text, or nothing at all. */
export const SCAN_ANSWER_PATHS = ["model", "cache", "text", "none"] as const;
export type ScanAnswerPath = (typeof SCAN_ANSWER_PATHS)[number];

/** A started batch (POST /api/v1/scan-sessions). Send `id` along with each photo as `sessionId`. */
export interface ScanSessionStart {
  id: string;
  /** The most photos this batch holds at a time (20). The server takes up to 30 different ones, for retakes. */
  limit: number;
  /** After this moment the batch takes no more photos (ISO 8601). */
  expiresAt: string;
}

const Count = z.number().int().min(0).max(100_000);

/**
 * What a finished batch came to: counts only, never a wine or a photo. Sent by the screen when the person is done
 * (POST /api/v1/scan-sessions/{id}/complete); the paid work itself is counted by the server, not taken from here.
 * Unknown keys are refused, so nothing but these five numbers can be stored with a batch.
 */
export const ScanSessionSummarySchema = z.strictObject({
  /** Different wines added to the cellar. */
  winesAdded: Count,
  /** Bottles added (a wine with quantity 3 counts 3; it still cost one reading at most). */
  bottlesAdded: Count,
  /** Photos the person left out. */
  skipped: Count,
  /** Photos that could not be read or added. */
  failed: Count,
  /** Photos offered to the shared bottle library. */
  photosContributed: Count,
});
export type ScanSessionSummary = z.infer<typeof ScanSessionSummarySchema>;

/** What the server counted for a completed batch (the answer of POST /api/v1/scan-sessions/{id}/complete). */
export interface ScanSessionTotals {
  status: "completed";
  /** Different photos taken, removed and retaken ones included (at most 30). */
  photoCount: number;
  /** Readings in all: a photo read again counts again here, not in `photoCount`. */
  readings: number;
  /** Paid model calls made. */
  modelCalls: number;
  /** Readings answered from the recognition cache (free). */
  cacheHits: number;
  /** Readings answered from the label text (free). */
  textHits: number;
}

/** The most readings of one photo in a batch (the first, and two retries). */
export const SCAN_ITEM_READINGS = 3;

// ---- Getting an answer back: what a device asks when it picks a batch up again -------------------------------

/** A stored answer is kept only up to this size (bytes of JSON); a larger one is simply not kept. */
export const SCAN_ANSWER_MAX_BYTES = 16_384;

/** One photo of a batch, as the server knows it: the client's own id for it, and the answer kept for it, if any. */
export interface ScanSessionItem {
  /** The id the client sent as `sessionItem` (the photo's `addKey`). */
  item: string;
  /** How often it was read in this batch (1 to `SCAN_ITEM_READINGS`). */
  readings: number;
  /**
   * What `POST /api/v1/scans` answered for its latest settled reading, exactly as it was answered then, or null:
   * never answered, not kept (too large), cleared (the batch was completed), or its photo is gone. The wines in
   * `matches` are those of that moment: match again against the wines as they are now before relying on them.
   */
  result: ScanResult | null;
}

/** The answer of `GET /api/v1/scan-sessions/{id}/items`. */
export interface ScanSessionItems {
  /** `open`: the batch still takes photos. Otherwise send no more photos with this id: start a new batch. */
  status: "open" | "completed" | "expired";
  /** Readings the server took but has not settled yet: an answer may still be on its way (ask again later). */
  pending: number;
  items: ScanSessionItem[];
}

/** At most this many keys per `POST /api/v1/bottles/lookup`. A batch holds `SCAN_BATCH_LIMIT` photos. */
export const ADD_LOOKUP_LIMIT = 30;

/** POST /api/v1/bottles/lookup: which of these idempotency keys already have their bottles in. */
export const AddLookupSchema = z.strictObject({
  keys: z.array(z.uuid()).min(1).max(ADD_LOOKUP_LIMIT),
});
export type AddLookup = z.infer<typeof AddLookupSchema>;

/** A key whose bottles are in. */
export interface KnownAdd {
  key: string;
  /**
   * What was added under the key, read back from the bottles as they are now (`replayed: true`, as a repeated
   * `POST /api/v1/bottles` would answer). Null when those bottles can no longer be read (removed since): the key
   * is still used up, so the add cannot be done again.
   */
  result: AddBottlesResult | null;
}

/** The answer of `POST /api/v1/bottles/lookup`: only the keys that are known. */
export interface KnownAdds {
  adds: KnownAdd[];
}
