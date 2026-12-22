import "server-only";
import type { CatalogSearchRow } from "@cellr/domain";
import type { ServerCalls } from "@/server/privileged/server-calls";
import { mapDbError } from "@/server/db/errors";

export interface CatalogSearchArgs {
  householdId: string;
  query: string;
  type: string | null;
  country: string | null;
  region: string | null;
  limit: number;
}

export interface CatalogSearchRepository {
  /**
   * Ranked rows from `public.catalog_search`, run by the server as the person (their membership check applies), or
   * null before that migration runs. `signal` stops waiting for the answer (the statement itself is finished by the
   * database).
   */
  search(args: CatalogSearchArgs, signal?: AbortSignal): Promise<CatalogSearchRow[] | null>;
}

/** Only the server searches (0078): the API spends the person's search budget before every call. */
export function createCatalogSearchRepository(
  calls: Pick<ServerCalls, "catalogSearch">,
): CatalogSearchRepository {
  return {
    async search({ householdId, query, type, country, region, limit }, signal) {
      const call = calls.catalogSearch({
        p_household_id: householdId,
        p_query: query,
        p_type: type as string,
        p_country: country as string,
        p_region: region as string,
        p_limit: limit,
      });
      const { data, error } = await (signal ? call.abortSignal(signal) : call);
      // Before 20261227000077 the function does not exist.
      if (error && (error.code === "PGRST202" || error.code === "42883")) return null;
      if (error) throw mapDbError(error);
      return (data ?? []) as CatalogSearchRow[];
    },
  };
}
