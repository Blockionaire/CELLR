import "server-only";
import type { ShareUsed } from "@/server/ai/budget";
import { getAiBudgetEnv } from "@/server/env";
import { logError, logWarn } from "@/server/log";
import { createServiceClient } from "./client";
import { isMissingFunction } from "./db-errors";

/**
 * Takes room for one AI call in the platform budget (public.ai_budget_hold, serialised in the database so
 * simultaneous calls cannot both take the last room). Returns the hold id, or null when the budget is used up.
 * Throws when the budget cannot be checked; the caller then lets the call through (see withBudget).
 * With no budget configured there is nothing to check and no database round trip.
 */
export async function holdAiBudget(task: string, estimateUsdMicro: number): Promise<string | null> {
  const { dailyUsdMicro, monthlyUsdMicro } = getAiBudgetEnv();
  if (dailyUsdMicro === null && monthlyUsdMicro === null) return "";
  const db = createServiceClient();
  if (!db) throw new Error("no service role");
  const { data, error } = await db.rpc("ai_budget_hold", {
    p_task: task,
    p_estimate: estimateUsdMicro,
    // Generated types say number; NULL is how the function is told "no limit of this kind".
    p_daily: dailyUsdMicro as number,
    p_monthly: monthlyUsdMicro as number,
  });
  if (error) {
    logError("ai_budget_check_failed", error);
    throw error;
  }
  if (data === null) logWarn("ai_budget_exhausted", { task });
  return data;
}

let warned = false;

/** Reading a label, in the scanner or in a shop: the cheapest call there is, and the one a cellar is filled with. */
const READS_A_LABEL: ReadonlySet<string> = new Set(["label_extraction", "purchase_check"]);
/**
 * What the other tasks may use of a person's day and month. The rest is kept for reading labels, so that scanning is the
 * last thing to stop. Labels are not held to it: they may use all of it.
 */
const SHARE_OF_OTHERS = 0.8;

/**
 * What one person may use, in micro-USD. The one place that decides it: amounts that differ from person to person would
 * be looked up here, and the database takes whatever it is given with the call.
 */
function personAmounts(task: string) {
  const { personDailyUsdMicro, personMonthlyUsdMicro, personStartUsdMicro } = getAiBudgetEnv();
  if (personDailyUsdMicro === null && personMonthlyUsdMicro === null) return null;
  const part = READS_A_LABEL.has(task) ? 1 : SHARE_OF_OTHERS;
  const of = (amount: number | null) =>
    amount === null ? null : Math.max(1, Math.floor(amount * part));
  return {
    daily: of(personDailyUsdMicro),
    monthly: of(personMonthlyUsdMicro),
    start: personStartUsdMicro,
  };
}

/**
 * The same for a call made for one person: their own share of the UTC day and month (AI_BUDGET_PERSON_DAILY_USD,
 * AI_BUDGET_PERSON_MONTHLY_USD), once the amount they start with is used (AI_BUDGET_PERSON_START_USD), is checked first,
 * then the total, in one step in the database (public.ai_budget_hold_for, migration 0092). Which share when that is used
 * up, null when the total is: the person then gets the plain, no-AI path. Until the migration is applied only the total
 * holds, with one log line per server instance; any other failure throws, as holdAiBudget does.
 */
export async function holdAiBudgetFor(
  userId: string,
  task: string,
  estimateUsdMicro: number,
  needsTotal: boolean,
  /** The person's own share must be held as well (`requireHold`): without it, or without 0092, no hold at all. */
  needsPerson = false,
): Promise<string | ShareUsed | null> {
  const { dailyUsdMicro, monthlyUsdMicro } = getAiBudgetEnv();
  const person = personAmounts(task);
  // "" = not configured: a call that requires a hold is then not made (withBudget).
  if (needsPerson && (person === null || (dailyUsdMicro === null && monthlyUsdMicro === null)))
    return "";
  // A limit per person does not bound the platform: with no total at all, a task that must not run without one is still
  // told that no budget is configured (withBudget).
  if (person === null || (needsTotal && dailyUsdMicro === null && monthlyUsdMicro === null))
    return holdAiBudget(task, estimateUsdMicro);
  const db = createServiceClient();
  if (!db) throw new Error("no service role");
  const { data, error } = await db.rpc("ai_budget_hold_for", {
    p_task: task,
    p_estimate: estimateUsdMicro,
    p_daily: dailyUsdMicro as number,
    p_monthly: monthlyUsdMicro as number,
    p_user: userId,
    p_person_daily: person.daily as number,
    p_person_monthly: person.monthly as number,
    p_person_start: person.start as number,
  });
  if (error && isMissingFunction(error)) {
    // Only the total could be held: not enough for a call that requires the person's share as well.
    if (needsPerson) throw new Error("person_hold_unavailable");
    if (!warned) {
      warned = true;
      logWarn("ai_budget_person_unchecked", { reason: "migration_0092_not_applied" });
    }
    return holdAiBudget(task, estimateUsdMicro);
  }
  if (error) {
    logError("ai_budget_check_failed", error);
    throw error;
  }
  const answer = data as { hold?: unknown; refused?: unknown } | null;
  if (typeof answer?.hold === "string") return answer.hold;
  const refused = answer?.refused;
  if (refused === "person-day" || refused === "person-month" || refused === "total") {
    // whose limit it was, never whose account
    logWarn("ai_budget_exhausted", { task, limit: refused });
    if (refused === "total") return null;
    return { share: refused === "person-day" ? "day" : "month" };
  }
  throw new Error("unexpected answer");
}

/**
 * Removes a hold, with one more try: once its call's usage is recorded on a database without migration 0092 (with it
 * the two are one step, recordAiUsage), and for a hold that arrived too late for its call, which was never sent
 * (withBudget's `release`). Never throws.
 */
export async function releaseAiBudget(holdId: string): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  const remove = () => db.from("ai_budget_holds").delete().eq("id", holdId);
  let { error } = await remove();
  if (error) ({ error } = await remove());
  if (error) logWarn("ai_budget_release_failed", { code: error.code });
}
