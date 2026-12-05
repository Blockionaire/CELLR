import "server-only";
import {
  DomainError,
  scanAllowanceOf,
  type RateLimitSetting,
  type ScanAllowanceOverrides,
} from "@cellr/domain";
import { logWarn } from "@/server/log";
import type { RateLimitRepository } from "./repository";

export interface RateLimit {
  bucket: string;
  limit: number;
  windowSeconds: number;
}

/**
 * Well-known limits live here so every endpoint spends from the same, reviewable budget.
 *
 * These are TECHNICAL SAFETY LIMITS: they stop a script or a runaway loop, never a person using the app, and they
 * are the same for every plan. Commercial Free/Premium limits are a separate, future decision (the scan allowance
 * per plan, `CELLR_SCAN_ALLOWANCE_*`, packages/domain/src/scan-plan.ts). Money is bounded on top of these by the
 * daily and monthly AI budget (`AI_BUDGET_DAILY_USD` / `AI_BUDGET_MONTHLY_USD`), which no limit here replaces.
 */
export const LIMITS = {
  events: { bucket: "events", limit: 120, windowSeconds: 60 },
  /**
   * Photos take storage and, for scans, money. Digitising a cellar sends about three per wine (the label, its
   * straightened label for the 3D bottle, and any bottle photos), so the default is generous. The number can be
   * set per deployment (`CELLR_UPLOAD_LIMIT_PER_HOUR`, `uploadLimit`); this is the default.
   */
  uploads: { bucket: "uploads", limit: 500, windowSeconds: 3600 },
  /** A conversation costs money too: a long evening of questions is fine, a script is not. */
  chat: { bucket: "chat", limit: 60, windowSeconds: 3600 },
  /** Sommelier 3.0's engines cost no model call, so more is allowed; a loop is still stopped. */
  sommelierEngine: { bucket: "sommelier_engine", limit: 300, windowSeconds: 3600 },
  /** A full copy of the household's data is a big read: plenty for a person, not for a loop. */
  export: { bucket: "export", limit: 10, windowSeconds: 3600 },
  /**
   * Every label read costs money: a person digitising a whole cellar is fine, a script is not. The actual number is
   * the plan's scan allowance (`scanLimitOf`), whose default is this one (DEFAULT_SCAN_ALLOWANCE).
   */
  scans: { bucket: "scans", limit: 200, windowSeconds: 3600 },
  /** A wine profile costs a call each; a person going through a cellar is fine, a loop is not. */
  insights: { bucket: "insights", limit: 40, windowSeconds: 3600 },
  /** A price lookup searches the web and costs the most; once a month per wine is the rule anyway. */
  valuations: { bucket: "valuations", limit: 30, windowSeconds: 3600 },
  /** Bringing a whole cellar in is heavy and rarely needed more than once. */
  import: { bucket: "import", limit: 6, windowSeconds: 3600 },
  /** Koopcheck comparisons read the whole cellar and taste (no AI): plenty for a shop visit, not for a loop. */
  purchaseCheck: { bucket: "purchase_check", limit: 120, windowSeconds: 3600 },
  /** Beta feedback: plenty for a person with a lot to say, not for a script filling the inbox. */
  feedback: { bucket: "feedback", limit: 10, windowSeconds: 3600 },
  /** Wine-name autocomplete: a debounced search per pause in typing; a long evening of entry, not a scraper. */
  catalogSearch: { bucket: "catalog_search", limit: 600, windowSeconds: 3600 },
} as const satisfies Record<string, RateLimit>;

/**
 * The scan budget for a plan's allowance (Scanner 2.0): the same `scans` bucket as always, so readings made before
 * and after a plan or a setting changes count against one window. With the default allowance this is `LIMITS.scans`.
 */
export const scanLimitOf = (allowance: { limit: number; windowSeconds: number }): RateLimit => ({
  bucket: LIMITS.scans.bucket,
  limit: allowance.limit,
  windowSeconds: allowance.windowSeconds,
});

/** A configured upload limit stays between these: never zero by accident, never without a ceiling. */
export const UPLOAD_LIMIT_BOUNDS = Object.freeze({ min: 1, max: 5000 });

/**
 * Reads `CELLR_UPLOAD_LIMIT_PER_HOUR`: a whole number of photos per person per hour. Unset, empty or nonsense keeps
 * the default (`LIMITS.uploads`); a number is kept within the bounds. There is no value for "unlimited".
 */
export function parseUploadLimit(value: string | undefined | null): number {
  return uploadLimitIsSet(value)
    ? Math.min(UPLOAD_LIMIT_BOUNDS.max, Number((value ?? "").trim()))
    : LIMITS.uploads.limit;
}

/** Whether the setting holds a usable number (otherwise the default applies, as if it were unset). */
export function uploadLimitIsSet(value: string | undefined | null): boolean {
  const text = (value ?? "").trim();
  return /^\d{1,9}$/.test(text) && Number(text) >= UPLOAD_LIMIT_BOUNDS.min;
}

/** The upload limit of this deployment (the same bucket whatever the number). */
export const uploadLimit = (configured: string | undefined | null): RateLimit => ({
  ...LIMITS.uploads,
  limit: parseUploadLimit(configured),
});

export function createRateLimiter(repo: RateLimitRepository) {
  /** Seconds until a call under this limit is allowed again; null when it cannot be told (never blocks). */
  const retryAfter = async (
    bucket: string,
    limit: number,
    windowSeconds: number,
  ): Promise<number | null> => {
    try {
      return await repo.retryAfter(bucket, limit, windowSeconds);
    } catch (error) {
      logWarn("rate_limit_retry_unknown", { bucket, reason: String(error) });
      return null;
    }
  };
  return {
    /**
     * Counts this call, or throws RATE_LIMITED (retryable) when the budget is spent. The error says which limit it
     * was and, where the server can tell, in how many seconds the person can go on.
     */
    async enforce({ bucket, limit, windowSeconds }: RateLimit): Promise<void> {
      if (!(await repo.consume(bucket, limit, windowSeconds))) {
        throw new DomainError("RATE_LIMITED", undefined, {
          retryable: true,
          limit: {
            name: bucket,
            max: limit,
            windowSeconds,
            retryAfterSeconds: await retryAfter(bucket, limit, windowSeconds),
          },
        });
      }
    },
  };
}

export type RateLimiter = ReturnType<typeof createRateLimiter>;

/**
 * Every per-person limit as this deployment enforces it, for the admin pages: the fixed ones, the upload limit as
 * configured, and the scan allowance per plan. Names the environment variable that set a number, never its value.
 */
export function rateLimitSettings(config: {
  uploadLimit: string | undefined | null;
  scanAllowances: ScanAllowanceOverrides;
}): RateLimitSetting[] {
  const fixed = Object.values(LIMITS)
    .filter((l) => l.bucket !== LIMITS.uploads.bucket && l.bucket !== LIMITS.scans.bucket)
    .map((l) => ({ ...l, source: "code" }));
  const upload = uploadLimit(config.uploadLimit);
  const scans = (["free", "premium"] as const).map((plan) => ({
    ...scanLimitOf(scanAllowanceOf(plan, config.scanAllowances)),
    plan,
    source:
      config.scanAllowances[plan] === undefined
        ? "code"
        : plan === "free"
          ? "CELLR_SCAN_ALLOWANCE_FREE"
          : "CELLR_SCAN_ALLOWANCE_PREMIUM",
  }));
  // One bucket for both plans: while their numbers are equal (the default) it is one limit, shown once.
  const [free, premium] = scans;
  const sameForAll = free!.limit === premium!.limit && free!.source === premium!.source;
  return [
    ...(sameForAll ? [{ ...LIMITS.scans, limit: free!.limit, source: free!.source }] : scans),
    {
      ...upload,
      source: uploadLimitIsSet(config.uploadLimit) ? "CELLR_UPLOAD_LIMIT_PER_HOUR" : "code",
    },
    ...fixed,
  ];
}
