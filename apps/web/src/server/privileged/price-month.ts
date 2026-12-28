import "server-only";
import { planCall } from "@/server/ai/models";
import { costOf, estimateCost } from "@/server/ai/pricing";
import {
  VALUATION_LIMITS,
  VALUATION_SYSTEM,
  valuationRequest,
} from "@/server/ai/prompts/valuation";
import type { AiUsage } from "@/server/ai/types";
import { allRows } from "@/server/db/paging";
import { getAiEnv, getPriceMonthUsdMicro } from "@/server/env";
import { createServiceClient } from "./client";

/**
 * - `unset`: no bound is configured, so looking up many prices at once is not offered.
 * - `room`: there is room for one more look-up.
 * - `done`: there is not, until this moment (the first of the next month, UTC, as the platform budget counts).
 */
export type PriceMonth = { kind: "unset" } | { kind: "room" } | { kind: "done"; until: string };

/**
 * The most one look-up is expected to cost: what the platform budget holds for it (server/ai/budget.ts), for a wine with
 * long names. Deliberately high, so that the last look-up of a month does not cross the bound.
 */
export function lookUpEstimateUsdMicro(): number {
  const facts = { producer: "", wine: "", year: 2000, region: null, country: null };
  const request = valuationRequest({ ...facts, currency: "EUR", language: "English" });
  // the room to think that this model gets counts too, as in what is held
  const { model, maxOutputTokens } = planCall(getAiEnv(), request);
  return estimateCost({
    model,
    promptChars: VALUATION_SYSTEM.length + 600,
    images: 0,
    maxOutputTokens,
    webSearch: true,
    searches: VALUATION_LIMITS.maxSearches,
  });
}

/** Look-ups that were made, but whose row could not be written: kept by this server process for its month. */
let unrecorded: Array<{
  householdId: string | null;
  userId: string;
  at: number;
  usdMicro: number;
}> = [];

/**
 * A look-up was paid for and its row in `ai_usage` could not be written (that is logged there, and its hold goes on
 * counting for the platform). The month counts it here instead, for as long as this server process lives.
 */
export function countUnrecordedLookUp(
  who: { householdId: string | null; userId: string },
  usage: AiUsage,
  now: Date = new Date(),
): void {
  const from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const usdMicro =
    costOf(usage).usdMicro ?? usage.budgetHold?.estimateUsdMicro ?? lookUpEstimateUsdMicro();
  const { householdId, userId } = who;
  unrecorded = [
    ...unrecorded.filter((u) => u.at >= from),
    { householdId, userId, at: now.getTime(), usdMicro },
  ];
}

/**
 * WHAT A HOUSEHOLD MAY SPEND ON PRICES IN A MONTH (AI_PRICES_HOUSEHOLD_MONTHLY_USD), read from what every look-up is
 * recorded to have cost (`ai_usage`). The bound holds for the household, whoever of it asked, and for the person,
 * whatever household they asked in: otherwise a new household would be a new month.
 *
 * It counts look-ups that are recorded, so those on their way at the same moment do not see each other: the clients ask
 * one at a time, and what a script could send at once is bounded by the person's hourly allowance and by the platform
 * budget, which is exact. A look-up whose cost is not known counts as the estimate. Throws when it cannot be read.
 */
export async function readPriceMonth(
  who: { householdId: string; userId: string },
  now: Date = new Date(),
): Promise<PriceMonth> {
  const bound = getPriceMonthUsdMicro();
  if (bound === null) return { kind: "unset" };
  const db = createServiceClient();
  if (!db) throw new Error("no service role");
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const until = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const { data, error } = await allRows((a, b) =>
    db
      .from("ai_usage")
      .select("id, user_id, household_id, cost_usd_micro, cost_hold_usd_micro")
      .eq("task", "wine_valuation")
      .gte("at", from.toISOString())
      .or(`household_id.eq.${who.householdId},user_id.eq.${who.userId}`)
      .order("id")
      .range(a, b),
  );
  if (error) throw error;
  const estimate = lookUpEstimateUsdMicro();
  let household = 0;
  let person = 0;
  for (const r of data) {
    const cost = r.cost_usd_micro ?? r.cost_hold_usd_micro ?? estimate;
    if (r.household_id === who.householdId) household += cost;
    if (r.user_id === who.userId) person += cost;
  }
  for (const u of unrecorded) {
    if (u.at < from.getTime()) continue;
    if (u.householdId === who.householdId) household += u.usdMicro;
    if (u.userId === who.userId) person += u.usdMicro;
  }
  return Math.max(household, person) + estimate <= bound
    ? { kind: "room" }
    : { kind: "done", until: until.toISOString() };
}
