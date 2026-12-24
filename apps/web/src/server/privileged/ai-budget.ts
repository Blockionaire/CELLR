import "server-only";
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

/**
 * The same for a call made for one person: their own share of the UTC day (AI_BUDGET_PERSON_DAILY_USD) is checked first,
 * then the total, in one step in the database (public.ai_budget_hold_for, migration 0092). Null when either is used up:
 * the person then gets the plain, no-AI path, as with the total. Until the migration is applied only the total holds,
 * with one log line per server instance; any other failure throws, as holdAiBudget does.
 */
export async function holdAiBudgetFor(
  userId: string,
  task: string,
  estimateUsdMicro: number,
  needsTotal: boolean,
): Promise<string | null> {
  const { dailyUsdMicro, monthlyUsdMicro, personDailyUsdMicro } = getAiBudgetEnv();
  // A limit per person does not bound the platform: with no total at all, a task that must not run without one is still
  // told that no budget is configured (withBudget).
  if (
    personDailyUsdMicro === null ||
    (needsTotal && dailyUsdMicro === null && monthlyUsdMicro === null)
  )
    return holdAiBudget(task, estimateUsdMicro);
  const db = createServiceClient();
  if (!db) throw new Error("no service role");
  const { data, error } = await db.rpc("ai_budget_hold_for", {
    p_task: task,
    p_estimate: estimateUsdMicro,
    p_daily: dailyUsdMicro as number,
    p_monthly: monthlyUsdMicro as number,
    p_user: userId,
    p_person_daily: personDailyUsdMicro,
  });
  if (error && isMissingFunction(error)) {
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
  // whose limit it was, never whose account
  if (answer?.refused === "person" || answer?.refused === "total") {
    logWarn("ai_budget_exhausted", { task, limit: answer.refused });
    return null;
  }
  throw new Error("unexpected answer");
}

/** Removes a hold once its call's usage is recorded (best effort: an unreleased hold expires on its own). */
export async function releaseAiBudget(holdId: string): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  const { error } = await db.from("ai_budget_holds").delete().eq("id", holdId);
  if (error) logWarn("ai_budget_release_failed", { code: error.code });
}
