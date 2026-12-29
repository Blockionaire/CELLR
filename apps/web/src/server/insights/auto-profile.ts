import "server-only";
import { DomainError, type AddBottles, type AddBottlesResult } from "@cellr/domain";
import { arrivalKey, type FirstArrival } from "@/server/cellar/arrivals";
import { logInfo } from "@/server/log";

/**
 * The automatic wine profile after a wine is added (A5; docs/AUTO-PROFILE.md has the cost and the reasoning).
 *
 * Behind one server switch, CELLR_AUTO_PROFILE, off by default. It runs after the add has answered (`after()` in
 * POST /api/v1/bottles, through `addThenProfile`), so the add never waits for it and never fails with it. Only for a
 * wine that came into the household for the very first time with this add: a replay, a second photo of the same
 * wine, a bottle more of a wine the household already had, and every wine a Wijnkelder import brought in (it never
 * goes through POST /bottles) never start one. So it is tried at most once per wine.
 *
 * It is bound to the household that received the bottles (read from the bottles themselves): every read, claim and
 * write is for that one, and it stops when it is no longer the person's active household.
 *
 * What already exists is taken for free first; only then is one paid for, through `generate`'s automatic mode: the
 * person's consent, the household's claim, the hourly per-person profile limit, and a budget hold that must succeed
 * for the person's share and the platform (never fail-open). Whatever stops it stops quietly: no profile, the
 * existing button, a log line with a code only.
 *
 * Calm and bounded per person: of the wines this person brought in for the first time in the last `windowMs`, in any
 * of their households (five in one, a switch, five in another is still five), only the first `max` get one, and they start `slotMs` apart in the order they came in. A wine whose arrival cannot be
 * found, or whose turn does not fit before the route's deadline, gets none.
 */
export const AUTO_PROFILE = {
  /** At most this many automatic profiles per person in one window: a real ceiling. */
  max: 5,
  /** One is started at most this often per person. */
  slotMs: 35_000,
  /** The arrivals that share one ceiling and one set of start times. */
  windowMs: 10 * 60_000,
  /** The route's own limit (`maxDuration`), from the moment the request came in. */
  routeMs: 300_000,
  /** Kept free at the end of the route: the usage is recorded and the claims given back. */
  settleMs: 25_000,
  /** What a profile needs once started: one research call and, after a failed search, the call without it. */
  profileMs: 60_000 + 40_000 + 10_000,
} as const;

export type AutoProfileOutcome =
  /** The switch is off. */
  | "off"
  /** The same add again: the first one already decided. */
  | "replayed"
  /** The household had this wine before: never automatic. */
  | "not-first"
  /** The bottles' household is not (or no longer) the person's active one. */
  | "moved"
  /** The wine has a profile now: its own, or the shared one taken for free. */
  | "reused"
  /** Its arrival cannot be told (not found, or the window too full to read): nothing is started on a guess. */
  | "unknown"
  /** Past the ceiling, or its turn does not fit before the deadline: this one keeps the button. */
  | "too-many"
  /** A profile was asked for (it may have been made by another request meanwhile). */
  | "asked"
  /** Something stopped it (no consent, a limit, the budget, the AI, an error): no profile, the button stays. */
  | "stopped";

export interface AutoProfileDeps {
  enabled: boolean;
  /** The one household the added bottles are in; null when that cannot be told. */
  householdOf: (bottleIds: readonly string[]) => Promise<string | null>;
  /** Whether this is still the person's active household. */
  isActive: (householdId: string) => Promise<boolean>;
  /** Every bottle of the vintage the household ever had, in any state. */
  bottlesOf: (householdId: string, vintageId: string) => Promise<number>;
  /**
   * The wines this person brought in for the first time since then, in every household of theirs, oldest first;
   * null when it cannot be told.
   */
  firstsSince: (since: Date) => Promise<FirstArrival[] | null>;
  /** What already exists, for free (never a model call), for that household: true when the wine has a profile now. */
  reuse: (vintageId: string, householdId: string) => Promise<boolean>;
  /** The paid path, automatic mode, bound to the household, with no paid call running past `deadline`. */
  generate: (vintageId: string, householdId: string, deadline: number) => Promise<void>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * When each of these wines may start its profile, by `arrivalKey` (household and wine): in the order they came in,
 * never before it came in, and at least `slotMs` after the one before, across all the person's households. The
 * same rows give the same times, whoever computes them.
 */
export function startTimes(
  arrivals: readonly FirstArrival[],
  slotMs: number = AUTO_PROFILE.slotMs,
): Map<string, number> {
  const key = (a: FirstArrival) => arrivalKey(a.householdId, a.vintageId);
  const ordered = [...arrivals].sort(
    (a, b) => a.at.getTime() - b.at.getTime() || key(a).localeCompare(key(b)),
  );
  const starts = new Map<string, number>();
  let next = Number.NEGATIVE_INFINITY;
  for (const arrival of ordered) {
    if (starts.has(key(arrival))) continue;
    const start = Math.max(arrival.at.getTime(), next);
    starts.set(key(arrival), start);
    next = start + slotMs;
  }
  return starts;
}

/** Why it stopped, for the log: an error code, never a message, a wine or a person. */
const reasonOf = (error: unknown): string =>
  error instanceof DomainError ? error.code : error instanceof Error ? "error" : "unknown";

/**
 * Runs after an add has answered. `startedAt`: when the request came in, from which the route's deadline counts.
 * Never throws: whatever happens, the add is done.
 */
export async function profileAfterAdd(
  deps: AutoProfileDeps,
  added: Pick<AddBottlesResult, "vintageId" | "bottleIds" | "replayed">,
  startedAt: number,
): Promise<AutoProfileOutcome> {
  if (!deps.enabled) return "off";
  if (added.replayed) return "replayed";
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = startedAt + AUTO_PROFILE.routeMs - AUTO_PROFILE.settleMs;
  try {
    const householdId = await deps.householdOf(added.bottleIds);
    if (householdId === null || !(await deps.isActive(householdId))) return "moved";
    // Only the bottles of this very add: the wine came in for the first time.
    const all = await deps.bottlesOf(householdId, added.vintageId);
    if (all !== added.bottleIds.length) return "not-first";
    if (await deps.reuse(added.vintageId, householdId)) return "reused";

    const from = now().getTime();
    // The person's arrivals in all their households: one ceiling and one set of start times per person.
    const arrivals = await deps.firstsSince(new Date(from - AUTO_PROFILE.windowMs));
    if (arrivals === null) return "unknown";
    const starts = startTimes(arrivals);
    const mine = arrivalKey(householdId, added.vintageId);
    const place = [...starts.keys()].indexOf(mine);
    if (place < 0) return "unknown";
    if (place >= AUTO_PROFILE.max) return "too-many";
    const wait = Math.max(0, starts.get(mine)! - from);
    if (from + wait + AUTO_PROFILE.profileMs > deadline) return "too-many";
    if (wait > 0) await sleep(wait);
    if (!(await deps.isActive(householdId))) return "moved";
    await deps.generate(added.vintageId, householdId, deadline);
    return "asked";
  } catch (error) {
    logInfo("auto_profile_stopped", { reason: reasonOf(error) });
    return "stopped";
  }
}

/**
 * POST /bottles: adds, answers, and only then (through `later`, Next's `after()`) asks for the automatic profile.
 * The answer says whether the server does that for this deployment (`autoProfile`), so a client never asks too.
 */
export async function addThenProfile(
  services: {
    addBottles: (input: AddBottles) => Promise<AddBottlesResult>;
    profileAfterAdd: (added: AddBottlesResult, startedAt: number) => Promise<AutoProfileOutcome>;
  },
  input: AddBottles,
  options: { enabled: boolean; later: (task: () => Promise<unknown>) => void; startedAt: number },
): Promise<AddBottlesResult> {
  const added = await services.addBottles(input);
  if (options.enabled) options.later(() => services.profileAfterAdd(added, options.startedAt));
  return { ...added, ...(options.enabled ? { autoProfile: true } : {}) };
}
