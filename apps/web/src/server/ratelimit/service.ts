import "server-only";
import {
  DomainError,
  scanAllowanceOf,
  type RateLimitSetting,
  type ScanAllowanceOverrides,
} from "@cellr/domain";
import { logError, logWarn } from "@/server/log";
import type { RateLimitRepository } from "./repository";

export interface RateLimit {
  bucket: string;
  limit: number;
  windowSeconds: number;
}

/**
 * Well-known limits live here so every endpoint spends from the same, reviewable budget. The database fixes the
 * same names, budgets and windows (private.app_rate_limits(), migrations 0070 and 0080; limits-parity.test.ts
 * compares the two): only the scan allowance of a plan is passed by the server.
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
   * straightened label for the 3D bottle, and any bottle photos), so the budget is generous. Changing it takes a
   * migration, like every budget but the scan allowance.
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
      // the error's code and name only, never its message
      logError("rate_limit_retry_unknown", error, { bucket });
      return null;
    }
  };
  const limited = ({ bucket, limit, windowSeconds }: RateLimit, retryAfterSeconds: number | null) =>
    new DomainError("RATE_LIMITED", undefined, {
      retryable: true,
      limit: { name: bucket, max: limit, windowSeconds, retryAfterSeconds },
    });
  const enforce = async (rate: RateLimit): Promise<void> => {
    if (!(await repo.consume(rate.bucket, rate.limit, rate.windowSeconds))) {
      throw limited(rate, await retryAfter(rate.bucket, rate.limit, rate.windowSeconds));
    }
  };
  return {
    /**
     * Counts this call, or throws RATE_LIMITED (retryable) when the budget is spent. The error says which limit it
     * was and, where the server can tell, in how many seconds the person can go on.
     */
    enforce,

    /**
     * For a call that should only count when it worked (a label scan, B9): its place in the budget is reserved
     * atomically now (migration 0097), so calls at the same moment can never pass the budget; RATE_LIMITED, exactly
     * as `enforce`, when it is spent. The caller gives the place back with `release()` when the call failed, and
     * keeps it when it worked. `release()` never throws and gives back at most once.
     *
     * Without 0097 (the function is missing), the call is counted as `enforce` counts it and `release()` does
     * nothing: exactly as before, never more open.
     */
    async ticket(rate: RateLimit): Promise<{ release: () => Promise<void> }> {
      const reserved = await repo.reserve(rate.bucket, rate.limit, rate.windowSeconds);
      if (reserved === "unavailable") {
        await enforce(rate);
        return { release: async () => {} };
      }
      if (reserved === null)
        throw limited(rate, await retryAfter(rate.bucket, rate.limit, rate.windowSeconds));
      let released = false;
      return {
        release: async () => {
          if (released) return;
          released = true;
          try {
            // false: not given back (the hour's ceiling of give-backs, or past the two minutes): the scan counts
            if (!(await repo.release(reserved)))
              logWarn("rate_limit_kept", { bucket: rate.bucket });
          } catch (error) {
            logError("rate_limit_not_given_back", error, { bucket: rate.bucket });
          }
        },
      };
    },
  };
}

export type RateLimiter = ReturnType<typeof createRateLimiter>;

/**
 * Every per-person limit as this deployment enforces it, for the admin pages: the fixed ones and the scan allowance
 * per plan. Names the environment variable that set a number, never its value.
 */
export function rateLimitSettings(config: {
  scanAllowances: ScanAllowanceOverrides;
}): RateLimitSetting[] {
  const fixed = Object.values(LIMITS)
    .filter((l) => l.bucket !== LIMITS.scans.bucket && l.bucket !== LIMITS.uploads.bucket)
    .map((l) => ({ ...l, source: "code" }));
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
    { ...LIMITS.uploads, source: "code" },
    ...fixed,
  ];
}
