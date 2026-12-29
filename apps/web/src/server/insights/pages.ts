import "server-only";
import type { BottleExtrasView, Valuation } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { isMissingTable, mapDbError } from "@/server/db/errors";
import { allRows } from "@/server/db/paging";
import {
  EXTRAS_COLUMNS,
  INSIGHT_COLUMNS,
  MAX_VALUATIONS,
  PRICE_MISS_COLUMNS,
  toExtras,
  toInsightRow,
  toPriceMiss,
  toValuation,
  VALUATION_COLUMNS,
} from "./repository";
import { PROFILE_TEXT_COLUMNS, toProfileTexts, type ProfileText } from "./texts";
import type { InsightRow, StoredPriceMiss } from "./types";

/**
 * What is stored about many vintages at once, for `GET /cellar/pages`: the reads of `getInsight`, `listValuations`,
 * `getPriceMiss` and `listExtras`, each in one question for all of them. Null = that database step has not been taken, as there.
 *
 * Reads only, as the person. It is built without the AI, without a budget and without the server's own writes
 * (services.ts), so nothing that starts here can ask the model or keep anything.
 */
export function createInsightPages(db: Db) {
  return {
    async insights(
      householdId: string,
      vintageIds: readonly string[],
    ): Promise<ReadonlyMap<string, InsightRow> | null> {
      const { data, error } = await allRows((from, to) =>
        db
          .from("vintage_insights")
          .select(`vintage_id, ${INSIGHT_COLUMNS}`)
          .eq("household_id", householdId)
          .in("vintage_id", [...vintageIds])
          .order("vintage_id")
          .range(from, to),
      );
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return new Map(data.map((r) => [r.vintage_id, toInsightRow(r)]));
    },

    /** The household's own texts in other languages than those of `insights`, by vintage (`listTexts`). */
    async texts(
      householdId: string,
      vintageIds: readonly string[],
    ): Promise<ReadonlyMap<string, ProfileText[]> | null> {
      const { data, error } = await allRows((from, to) =>
        db
          .from("vintage_profile_texts")
          .select(`vintage_id, ${PROFILE_TEXT_COLUMNS}`)
          .eq("household_id", householdId)
          .in("vintage_id", [...vintageIds])
          .order("vintage_id")
          .order("language")
          .range(from, to),
      );
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      const of = new Map<string, ProfileText[]>();
      for (const r of data)
        of.set(r.vintage_id, [...(of.get(r.vintage_id) ?? []), ...toProfileTexts([r])]);
      return of;
    },

    /** Per vintage the newest MAX_VALUATIONS, oldest first. */
    async valuations(
      householdId: string,
      vintageIds: readonly string[],
    ): Promise<ReadonlyMap<string, Valuation[]> | null> {
      const { data, error } = await allRows((from, to) =>
        db
          .from("vintage_valuations")
          .select(`vintage_id, ${VALUATION_COLUMNS}`)
          .eq("household_id", householdId)
          .in("vintage_id", [...vintageIds])
          .order("valued_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      const newest = new Map<string, Valuation[]>();
      for (const r of data) {
        const list = newest.get(r.vintage_id) ?? [];
        if (list.length < MAX_VALUATIONS) list.push(toValuation(r));
        newest.set(r.vintage_id, list);
      }
      for (const list of newest.values()) list.reverse();
      return newest;
    },

    /** The last look-up of each that found no price. None as well when that database step has not been taken. */
    async priceMisses(
      householdId: string,
      vintageIds: readonly string[],
    ): Promise<ReadonlyMap<string, StoredPriceMiss>> {
      const { data, error } = await allRows((from, to) =>
        db
          .from("valuation_misses")
          .select(`vintage_id, ${PRICE_MISS_COLUMNS}`)
          .eq("household_id", householdId)
          .in("vintage_id", [...vintageIds])
          .order("vintage_id")
          .range(from, to),
      );
      if (error && isMissingTable(error)) return new Map();
      if (error) throw mapDbError(error);
      return new Map(data.map((r) => [r.vintage_id, toPriceMiss(r)]));
    },

    /** Of every bottle in the cellar of these vintages, by bottle. */
    async extras(
      householdId: string,
      vintageIds: readonly string[],
    ): Promise<ReadonlyMap<string, BottleExtrasView> | null> {
      const { data, error } = await allRows((from, to) =>
        db
          .from("bottle_extras")
          .select(`${EXTRAS_COLUMNS}, bottles!inner(status, vintage_id)`)
          .eq("household_id", householdId)
          .eq("bottles.status", "in_cellar")
          .in("bottles.vintage_id", [...vintageIds])
          .order("bottle_id")
          .range(from, to),
      );
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return new Map(data.map((r) => [r.bottle_id, toExtras(r)]));
    },
  };
}

export type InsightPages = ReturnType<typeof createInsightPages>;
