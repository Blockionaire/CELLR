import "server-only";
import type { Db } from "@/server/db/clients";
import { mapDbError } from "@/server/db/errors";

/** A wine whose very first bottle came into the household at `at`. */
export interface FirstArrival {
  vintageId: string;
  at: Date;
}

/** At most this many bottles are looked at for one window: far more than one Bulk Scan adds. */
const WINDOW_ROWS = 500;

/**
 * When wines came into a household, for the automatic wine profile after an add (server/insights/auto-profile.ts).
 * Read as the person, under row-level security; reads only, and names no bottle, price or place.
 */
export function createArrivalsRepository(db: Db) {
  return {
    /** Every bottle of this vintage the household ever had, in any state (in the cellar, drunk, given away). */
    async bottlesOf(householdId: string, vintageId: string): Promise<number> {
      const { count, error } = await db
        .from("bottles")
        .select("id", { count: "exact", head: true })
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId);
      if (error) throw mapDbError(error);
      return count ?? 0;
    },

    /**
     * The wines whose first bottle ever came in since `since`, oldest first, each with that moment. A wine that
     * already had a bottle before `since` is left out: it did not come in for the first time.
     */
    async firstsSince(householdId: string, since: Date): Promise<FirstArrival[]> {
      const { data, error } = await db
        .from("bottles")
        .select("vintage_id, created_at")
        .eq("household_id", householdId)
        .gte("created_at", since.toISOString())
        .order("created_at")
        .order("vintage_id")
        .limit(WINDOW_ROWS);
      if (error) throw mapDbError(error);
      const first = new Map<string, Date>();
      for (const row of data ?? [])
        if (!first.has(row.vintage_id)) first.set(row.vintage_id, new Date(row.created_at));
      if (first.size === 0) return [];
      const { data: older, error: olderError } = await db
        .from("bottles")
        .select("vintage_id")
        .eq("household_id", householdId)
        .in("vintage_id", [...first.keys()])
        .lt("created_at", since.toISOString())
        .limit(WINDOW_ROWS);
      if (olderError) throw mapDbError(olderError);
      for (const row of older ?? []) first.delete(row.vintage_id);
      return [...first].map(([vintageId, at]) => ({ vintageId, at }));
    },
  };
}

export type ArrivalsRepository = ReturnType<typeof createArrivalsRepository>;
