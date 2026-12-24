import "server-only";
import type { PriceMissReason } from "@cellr/domain";
import type { AiErrorKind } from "@/server/ai";
import { logError } from "@/server/log";
import { createServiceClient } from "./client";
import { isMissingFunction } from "./db-errors";

/**
 * What one paid price lookup came to, for the daily counts: words and numbers only. Never the wine, a page, a price, the
 * person or the household.
 */
export interface PriceLookupCount {
  /** `value`: a price for this vintage; `other_vintages`: only those; `none`: no price; `failed`: no answer. */
  outcome: "value" | "other_vintages" | "none" | "failed";
  /**
   * Why there is no value: the check that left no page, or how the lookup failed (`no_search`: an answer, but no search
   * that completed and reported a page). Null with a value.
   */
  reason: PriceMissReason | AiErrorKind | "no_search" | null;
  /** The wine was asked about with a vintage. */
  vintageGiven: boolean;
  /** Web calls the provider ran: searches and opened pages. */
  searches: number;
  /** Pages the answer named. */
  sources: number;
}

/** Adds one lookup to today's counts (private.price_lookup_counts, 0090). Never throws; before that step it does nothing. */
export async function countPriceLookup(count: PriceLookupCount): Promise<void> {
  try {
    const db = createServiceClient();
    if (!db) return;
    const { error } = await db.rpc("count_price_lookup", {
      p_outcome: count.outcome,
      // the database's word for "no reason"
      p_reason: count.reason ?? "-",
      p_vintage_given: count.vintageGiven,
      p_searches: count.searches,
      p_sources: count.sources,
    });
    if (error && !isMissingFunction(error)) logError("price_lookup_uncounted", error);
  } catch (error) {
    logError("price_lookup_uncounted", error);
  }
}
