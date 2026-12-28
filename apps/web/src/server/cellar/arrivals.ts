import "server-only";
import type { Db } from "@/server/db/clients";
import { mapDbError } from "@/server/db/errors";

/** A wine whose very first bottle came into the household at `at`. */
export interface FirstArrival {
  vintageId: string;
  at: Date;
}

/**
 * At most this many bottles are read for one window. A window with more cannot be told completely, and is then
 * answered `null` (unknown): the automatic profile starts nothing on an unknown window.
 */
const WINDOW_ROWS = 500;

/**
 * When wines came into a household, for the automatic wine profile after an add (server/insights/auto-profile.ts).
 * Read as the person, under row-level security; reads only, and names no bottle, price or place.
 */
export function createArrivalsRepository(db: Db, userId: string) {
  return {
    /** The one household these bottles are in; null when they are not all in one this person can see. */
    async householdOf(bottleIds: readonly string[]): Promise<string | null> {
      if (bottleIds.length === 0) return null;
      const { data, error } = await db
        .from("bottles")
        .select("household_id")
        .in("id", [...bottleIds]);
      if (error) throw mapDbError(error);
      const found = new Set((data ?? []).map((row) => row.household_id));
      return (data ?? []).length === bottleIds.length && found.size === 1 ? [...found][0]! : null;
    },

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
     * The wines whose first bottle ever came in since `since` and that THIS PERSON added, oldest first, each with that
     * moment. A wine that already had a bottle before `since` is left out. Null when the window has more bottles than
     * can be read at once: it cannot be told, so nothing is started on it.
     */
    async firstsSince(householdId: string, since: Date): Promise<FirstArrival[] | null> {
      const { data, error } = await db
        .from("bottles")
        .select("vintage_id, created_at")
        .eq("household_id", householdId)
        .eq("added_by", userId)
        .gte("created_at", since.toISOString())
        .order("created_at")
        .order("vintage_id")
        .limit(WINDOW_ROWS + 1);
      if (error) throw mapDbError(error);
      const rows = data ?? [];
      if (rows.length > WINDOW_ROWS) return null;
      const first = new Map<string, Date>();
      for (const row of rows)
        if (!first.has(row.vintage_id)) first.set(row.vintage_id, new Date(row.created_at));
      if (first.size === 0) return [];
      // Any older bottle leaves a wine out; more older bottles than can be read: unknown, as above.
      const { data: older, error: olderError } = await db
        .from("bottles")
        .select("vintage_id")
        .eq("household_id", householdId)
        .in("vintage_id", [...first.keys()])
        .lt("created_at", since.toISOString())
        .limit(WINDOW_ROWS + 1);
      if (olderError) throw mapDbError(olderError);
      if ((older ?? []).length > WINDOW_ROWS) return null;
      for (const row of older ?? []) first.delete(row.vintage_id);
      return [...first].map(([vintageId, at]) => ({ vintageId, at }));
    },
  };
}

export type ArrivalsRepository = ReturnType<typeof createArrivalsRepository>;
