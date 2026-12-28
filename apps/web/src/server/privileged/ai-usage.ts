import "server-only";
import { costOf } from "@/server/ai/pricing";
import type { AiUsage } from "@/server/ai/types";
import { logError, logWarn } from "@/server/log";
import { releaseAiBudget } from "./ai-budget";
import { createServiceClient } from "./client";
import { isMissingStep } from "./db-errors";
import { countUnrecordedLookUp } from "./price-month";

export type AiUsageStatus =
  "ok" | "error" | "timeout" | "invalid_output" | "rate_limited" | "budget_exhausted";

export interface AiUsageEntry {
  userId: string;
  householdId: string | null;
  task: string;
  status: AiUsageStatus;
  usage: AiUsage;
}

/**
 * Every AI call is accounted for: what, by whom, which model actually answered, how big, how long, how it
 * ended, and what it cost (an estimate in micro-USD from the versioned price list; NULL when unknown, never a
 * made-up 0). One row per call, all its attempts included, so nothing is counted twice. Written with the service
 * role because people cannot write their own usage; if the key is missing or the write fails, the call it
 * describes has already happened and must not fail because of it.
 *
 * A call that held room in the budget is settled in one step in the database (public.ai_usage_settle, migration 0092): the
 * row is written, dated as its hold, and the hold removed, both or neither, and once per hold, so a second try is safe
 * when it is not known whether the first arrived. If it fails twice (or there is no database), the hold stays and keeps
 * counting as spent for its day and month: spending that was not accounted for is never forgotten, at worst the budget is
 * a little too careful. Until that migration is applied: the row first, and then the hold, as before. That older way is
 * taken only when the FIRST answer is that there is no such function, so nothing was done yet. After an answer that is
 * unknown it could write the same call twice. A household's month of price look-ups is added up from the
 * rows, so a look-up that has none is counted there apart.
 */
export async function recordAiUsage(entry: AiUsageEntry): Promise<void> {
  const { usage } = entry;
  const cost = costOf(usage);
  const db = createServiceClient();
  if (!db) return;
  {
    const hold = usage.budgetHold;
    const row = {
      user_id: entry.userId,
      household_id: entry.householdId,
      task: entry.task,
      model: usage.servedModel ?? usage.model,
      tokens_in: usage.tokensIn,
      tokens_out: usage.tokensOut,
      latency_ms: usage.latencyMs,
      status: entry.status,
    };
    const full = {
      ...row,
      tokens_cached_in: usage.tokensCachedIn ?? 0,
      web_search_calls: usage.webSearchCalls ?? 0,
      cost_usd_micro: cost.usdMicro,
      // Unknown cost: the budget keeps counting what it held for the call.
      cost_hold_usd_micro: cost.usdMicro === null ? (hold?.estimateUsdMicro ?? null) : null,
      pricing_version: cost.pricingVersion,
    };
    if (hold) {
      const settle = () => db.rpc("ai_usage_settle", { p_hold: hold.id, p_usage: full });
      let { data, error } = await settle();
      if (!(error && isMissingStep(error, "ai_usage_settle"))) {
        if (error) ({ data, error } = await settle());
        if (error) logError("ai_usage_not_recorded", error);
        // paid for, but its hold was not there: kept apart in the database and shown on /admin, counted for no day
        else if (data === "no-hold") logWarn("ai_usage_without_hold", { task: entry.task });
        const written = !error && (data === "recorded" || data === "repeated");
        if (!written && entry.task === "wine_valuation") countUnrecordedLookUp(entry, usage);
        return;
      }
    }
    let { error } = await db.from("ai_usage").insert(full);
    // Before the cost migration has run (PGRST204: unknown column), the plain row is still worth keeping.
    if (error?.code === "PGRST204" || error?.code === "42703")
      ({ error } = await db.from("ai_usage").insert(row));
    if (error) {
      logError("ai_usage_not_recorded", error);
      if (entry.task === "wine_valuation") countUnrecordedLookUp(entry, usage);
      return;
    }
  }
  if (usage.budgetHold) await releaseAiBudget(usage.budgetHold.id);
}
