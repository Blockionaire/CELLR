import "server-only";
import { DomainError, type AddBottlesResult } from "@cellr/domain";
import type { FirstArrival } from "@/server/cellar/arrivals";
import { logInfo } from "@/server/log";

/**
 * The automatic wine profile after a wine is added (A5; docs/AUTO-PROFILE.md has the cost and the reasoning).
 *
 * Behind one server switch, CELLR_AUTO_PROFILE, off by default. It runs after the add has answered (`after()` in
 * POST /api/v1/bottles), so the add never waits for it and never fails with it. Only for a wine that came into the
 * household for the very first time with this add: a retry of the same add (a replay), a second photo of the same
 * wine in a Bulk Scan, a bottle more of a wine the household already had, and every wine a Wijnkelder import brought
 * in (it never goes through POST /bottles) never start one. So it is tried at most once per wine, ever.
 *
 * What already exists is taken for free first (the household's own profile, or the shared one); only then is one
 * paid for, through exactly the path a tap takes (`generate`): the person's existing AI consent, the household's
 * claim (one request per wine pays), the hourly per-person profile limit and the budget hold with the person's
 * share. No new limit, no limit changed. Whatever stops it (no consent, a limit, the budget, the AI, our own error)
 * stops it quietly: no profile, the existing button stays, nothing is shown to the person.
 *
 * Calm in a Bulk Scan: the household's wines that came in for the first time in the last minutes are given start
 * times one `slotMs` apart, in the order they came in (`startTimes`), and each waits for its own. Every add computes
 * the same times from the same rows, so no coordination is needed. A wine whose start would be more than `waitMs`
 * away is not started: it keeps the button, and the person (or the web's "write the rest" offer) asks for it.
 */
export const AUTO_PROFILE = {
  /** A researched profile takes about 20 to 45 seconds; one is started at most this often per household. */
  slotMs: 45_000,
  /** The longest a profile waits for its turn: with the call itself it stays well inside the route's 300 s. */
  waitMs: 180_000,
  /** The arrivals that share the start times: longer than any wait, so every add sees the same earlier ones. */
  windowMs: 10 * 60_000,
} as const;

export type AutoProfileOutcome =
  /** The switch is off. */
  | "off"
  /** The same add again: the first one already decided. */
  | "replayed"
  /** The household had this wine before: never automatic. */
  | "not-first"
  /** The wine has a profile now: its own, or the shared one taken for free. */
  | "reused"
  /** Too many wines came in at once: this one keeps the button. */
  | "too-many"
  /** A profile was asked for, the way a tap asks (it may have been made by another request meanwhile). */
  | "asked"
  /** Something stopped it (no consent, a limit, the budget, the AI, an error): no profile, the button stays. */
  | "stopped";

export interface AutoProfileDeps {
  enabled: boolean;
  householdId: () => Promise<string>;
  /** Every bottle of the vintage the household ever had, in any state. */
  bottlesOf: (householdId: string, vintageId: string) => Promise<number>;
  /** The wines whose first bottle ever came in since then, oldest first. */
  firstsSince: (householdId: string, since: Date) => Promise<FirstArrival[]>;
  /** What already exists, for free (never a model call): true when the wine has a profile now. */
  reuse: (vintageId: string) => Promise<boolean>;
  /** The paid path, in its automatic mode (`insights.generate(id, { automatic: true })`). */
  generate: (vintageId: string) => Promise<void>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * When each of these wines may start its profile: in the order they came in, never before it came in, and at least
 * `slotMs` after the one before. The same rows give the same times, whoever computes them.
 */
export function startTimes(
  arrivals: readonly FirstArrival[],
  slotMs: number = AUTO_PROFILE.slotMs,
): Map<string, number> {
  const ordered = [...arrivals].sort(
    (a, b) => a.at.getTime() - b.at.getTime() || a.vintageId.localeCompare(b.vintageId),
  );
  const starts = new Map<string, number>();
  let next = Number.NEGATIVE_INFINITY;
  for (const { vintageId, at } of ordered) {
    if (starts.has(vintageId)) continue;
    const start = Math.max(at.getTime(), next);
    starts.set(vintageId, start);
    next = start + slotMs;
  }
  return starts;
}

/** Why it stopped, for the log: an error code, never a message, a wine or a person. */
const reasonOf = (error: unknown): string =>
  error instanceof DomainError ? error.code : error instanceof Error ? "error" : "unknown";

/** Runs after an add has answered. Never throws: whatever happens, the add is done. */
export async function profileAfterAdd(
  deps: AutoProfileDeps,
  added: Pick<AddBottlesResult, "vintageId" | "bottleIds" | "replayed">,
): Promise<AutoProfileOutcome> {
  if (!deps.enabled) return "off";
  if (added.replayed) return "replayed";
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  try {
    const householdId = await deps.householdId();
    // Only the bottles of this very add: the wine came in for the first time.
    const all = await deps.bottlesOf(householdId, added.vintageId);
    if (added.bottleIds.length === 0 || all !== added.bottleIds.length) return "not-first";
    if (await deps.reuse(added.vintageId)) return "reused";

    const from = now().getTime();
    const arrivals = await deps.firstsSince(householdId, new Date(from - AUTO_PROFILE.windowMs));
    const start = startTimes(arrivals).get(added.vintageId) ?? from;
    const wait = start - from;
    if (wait > AUTO_PROFILE.waitMs) return "too-many";
    if (wait > 0) await sleep(wait);
    await deps.generate(added.vintageId);
    return "asked";
  } catch (error) {
    logInfo("auto_profile_stopped", { reason: reasonOf(error) });
    return "stopped";
  }
}
