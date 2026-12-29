import "server-only";
import type { AiSharePeriod } from "@cellr/domain";
import { logWarn } from "@/server/log";
import { estimateCost } from "./pricing";
import type { AiResult, AiTask, GenerateObjectRequest, LlmProvider } from "./types";

/** This person's own share is used up, not the budget for everybody. */
export interface ShareUsed {
  share: AiSharePeriod;
}

/**
 * Takes room in the platform budget for one call: a hold id, null when the budget is used up, which share when only
 * this person's is, or "" when no budget is configured (nothing to hold). Throws when the budget cannot be checked.
 */
export type BudgetHolder = (
  task: string,
  estimateUsdMicro: number,
  /** `person`: the person's own share must be held too, or the holder answers "" (not configured) or throws. */
  need?: { person: boolean },
) => Promise<string | ShareUsed | null>;

/**
 * How long a call that requires a hold (`requireHold`) waits for it; no answer in time is no hold, and no call. A hold
 * that the database still takes after that is given back at once (`release`), as for a call never sent.
 */
export const REQUIRED_HOLD_TIMEOUT_MS = 5_000;

/** `work` within `ms`, or a rejection; when the time is up first, `expired` is told (once). */
const inTime = <T>(work: Promise<T>, ms: number, expired: () => void): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      expired();
      reject(new Error("budget_hold_timeout"));
    }, ms);
    work.then(
      (value) => (clearTimeout(timer), resolve(value)),
      (error: unknown) => (clearTimeout(timer), reject(error)),
    );
  });

/**
 * What a task does when the platform budget CANNOT BE CHECKED (the database is down, the hold function is missing)
 * or when NO BUDGET IS CONFIGURED at all.
 *
 * - "open": the call goes ahead. The five paths that existed before the Wine Intelligence epic keep this, as
 *   documented: a broken guard must not switch scanning or the sommelier off for everyone. Each is still bounded
 *   per person by its own rate limit, which fails closed. For a label scan and a Koopcheck photo that is the scan
 *   allowance plus at most 20 failed scans given back per hour (migration 0097, docs/SCAN-COUNTING.md), and the
 *   uploads budget for every photo.
 * - "closed": the call is not made and answers `budget`, so the feature takes its no-AI path. EVERY TASK NOT LISTED
 *   HERE is closed: a new paid path cannot spend when its spending cannot be bounded (WI-00, R-18). Opening one is a
 *   deliberate edit of this list, in review.
 */
export const BUDGET_MODES: Record<AiTask, "open" | "closed"> = {
  label_extraction: "open",
  purchase_check: "open",
  wine_insight: "open",
  wine_valuation: "open",
  sommelier_chat: "open",
};
// The type makes the decision unavoidable: a task added to `AiTask` does not compile until its mode is written
// here. At run time anything not listed (a cast, a typo) is closed.
export const budgetModeOf = (task: string): "open" | "closed" =>
  Object.hasOwn(BUDGET_MODES, task) ? BUDGET_MODES[task as AiTask] : "closed";
export const BUDGET_FAIL_OPEN: ReadonlySet<string> = new Set(
  Object.entries(BUDGET_MODES)
    .filter(([, mode]) => mode === "open")
    .map(([task]) => task),
);

/**
 * The platform-wide AI budget around any provider. Before a call, its deliberately high estimate is held
 * against the daily and monthly limits (atomically, in the database); a call that would cross a limit is not
 * made and answers `budget`, so each feature takes its plain, no-AI path. The hold rides on the usage and is
 * settled when the usage is recorded (with its real cost, or, when that is unknown, the hold's amount), for the day and
 * month in which it was taken.
 *
 * If the budget cannot be checked (no database, a missing migration) a call of one of the EXISTING tasks goes
 * ahead: a broken guard must not switch AI off for everyone. That is the documented trade-off of an
 * application-level budget. Any other task (`budgetModeOf` = "closed") is refused instead, and is also refused when
 * no budget is configured: see `BUDGET_FAIL_OPEN`.
 */
export function withBudget(
  provider: LlmProvider,
  planOf: (request: GenerateObjectRequest<unknown>) => { model: string; maxOutputTokens: number },
  hold: BudgetHolder,
  /** Gives back a hold whose call was never sent (one that arrived after `REQUIRED_HOLD_TIMEOUT_MS`). Never throws. */
  release: (holdId: string) => Promise<void> = async () => {},
  /**
   * Keeps work alive after the answer has gone out: the give-back of a late hold. On the server this is the
   * platform's `after` (server/services.ts), so the function is not frozen before the hold is given back; without it
   * the give-back still runs, but nothing waits for it.
   */
  keep: (work: Promise<void>) => void = (work) => void work,
): LlmProvider {
  return {
    async generateObject<T>(request: GenerateObjectRequest<T>): Promise<AiResult<T>> {
      const { model, maxOutputTokens } = planOf(request as GenerateObjectRequest<unknown>);
      const estimate = estimateCost({
        model,
        promptChars: request.system.length + request.user.length,
        images: request.images?.length ?? 0,
        maxOutputTokens,
        webSearch: request.webSearch === true,
        ...(request.maxSearches !== undefined ? { searches: request.maxSearches } : {}),
      });
      const required = request.requireHold === true;
      const strict = required || budgetModeOf(request.task) === "closed";
      let holdId: string | null | undefined;
      let used: ShareUsed | null = null;
      try {
        const asked = hold(request.task, estimate, { person: required });
        // Too late: no call is made for it, and a hold taken after all is given back, so it is not charged. The
        // give-back is kept alive past the answer (`keep`).
        const late = async (answer: string | ShareUsed | null) => {
          logWarn("ai_budget_hold_late", { task: request.task });
          if (typeof answer === "string" && answer !== "") await release(answer).catch(() => {});
        };
        const expired = () => keep(asked.then(late, () => {}));
        const answer = await (required ? inTime(asked, REQUIRED_HOLD_TIMEOUT_MS, expired) : asked);
        if (answer !== null && typeof answer === "object") used = answer;
        holdId = used ? null : (answer as string | null);
      } catch {
        // could not check: an existing task goes ahead without a hold; a new one is not made
        holdId = strict ? null : undefined;
        budgetUnguarded(request.task, "unchecked", strict);
      }
      // "" = no budget configured: nothing bounds a new paid path, so it is not made
      if (holdId === "") budgetUnguarded(request.task, "unconfigured", strict);
      if (holdId === "" && strict) holdId = null;
      if (holdId === null)
        return {
          ok: false,
          kind: "budget",
          ...(used ? { share: used.share } : {}),
          usage: { model, tokensIn: 0, tokensOut: 0, latencyMs: 0, notSent: true, reported: true },
        };
      const result = await provider.generateObject(request);
      if (holdId) result.usage.budgetHold = { id: holdId, estimateUsdMicro: estimate };
      return result;
    },
  };
}

/** At most one warning per task and cause in this window, per server instance; the rest are counted. */
export const BUDGET_WARNING_WINDOW_MS = 10 * 60 * 1000;
const lastWarned = new Map<string, { at: number; suppressed: number }>();

/**
 * A call that the platform budget did not guard: the budget could not be checked (`unchecked`) or none is configured
 * (`unconfigured`). Behaviour is unchanged (an `open` task goes ahead, a `closed` one is refused); this only makes it
 * visible. The task name, the cause and the outcome, never the request, an estimate, an error text or an id; at most
 * one line per task and cause per window, with the number left out since the last one.
 */
export function budgetUnguarded(
  task: string,
  cause: "unchecked" | "unconfigured",
  refused: boolean,
  now: number = Date.now(),
): void {
  const key = `${task}:${cause}`;
  const last = lastWarned.get(key);
  if (last && now - last.at < BUDGET_WARNING_WINDOW_MS) {
    last.suppressed += 1;
    return;
  }
  logWarn("ai_budget_unguarded", {
    task: budgetModeOf(task) === "closed" && !Object.hasOwn(BUDGET_MODES, task) ? "unlisted" : task,
    cause,
    outcome: refused ? "refused" : "went-ahead",
    suppressed: last?.suppressed ?? 0,
  });
  lastWarned.set(key, { at: now, suppressed: 0 });
}

/** For tests: forget which warnings were written. */
export function resetBudgetWarnings(): void {
  lastWarned.clear();
}
