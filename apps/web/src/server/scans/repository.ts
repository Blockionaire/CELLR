import "server-only";
import {
  publicSearchHits,
  type CatalogSearchHit,
  type LabelTextCandidate,
  type WineType,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";

export interface Confirmation {
  wineId: string;
  year: number | null;
}

export interface ScanRepository {
  /**
   * What this household confirmed an identical photo (same fingerprint) to be: one row per distinct wine and
   * year. Null when the cache is not available (its database step has not been taken yet).
   */
  recall(householdId: string, fingerprint: string): Promise<Confirmation[] | null>;
  /**
   * The wines this household can see (its own and the catalogue's) whose producer or name is one of these printed
   * phrases, plus its own wines verifiably linked to those (Sprint S). Bounded by the database. Null when the lookup
   * is not available (its database step has not been taken yet).
   */
  findByText(householdId: string, phrases: string[]): Promise<LabelTextCandidate[] | null>;
  /**
   * The records of sources shown to people (public scope, verified rights) whose producer AND name are both among
   * these printed phrases, and that no admin linked to a canonical wine (`find_records_by_label_text`, at most 40).
   * Null when the lookup is not available (20261213000063 not taken yet).
   */
  findRecordsByText(householdId: string, phrases: string[]): Promise<CatalogSearchHit[] | null>;
}

/**
 * Before 20261029000021 (recall), 20261108000031 (findByText) or 20261213000063 (findRecordsByText) the function does
 * not exist.
 */
const missing = (error: { code?: string }) => error.code === "PGRST202" || error.code === "42883";

/** Read as the signed-in person: the database function runs under their own row-level security. */
export function createScanRepository(db: Db): ScanRepository {
  return {
    async recall(householdId, fingerprint) {
      const { data, error } = await db.rpc("recall_confirmed_scan", {
        p_household_id: householdId,
        p_fingerprint: fingerprint,
      });
      if (error) {
        if (missing(error)) return null;
        throw error;
      }
      return (data ?? []).map((r) => ({ wineId: r.wine_id, year: r.year }));
    },

    async findByText(householdId, phrases) {
      const { data, error } = await db.rpc("find_wines_by_label_text", {
        p_household_id: householdId,
        p_phrases: phrases,
      });
      if (error) {
        if (missing(error)) return null;
        throw error;
      }
      return (data ?? []).map((r) => ({
        wine: {
          id: r.wine_id,
          producer: r.producer,
          name: r.name,
          type: r.wine_type as WineType,
          countryCode: r.country_code ?? null,
          region: r.region ?? null,
          ...(r.canonical ? { catalog: true, aliases: r.aliases ?? [] } : {}),
        },
        linkedTo: r.linked_to ?? null,
      }));
    },

    async findRecordsByText(householdId, phrases) {
      const { data, error } = await db.rpc("find_records_by_label_text", {
        p_household_id: householdId,
        p_phrases: phrases,
      });
      if (error) {
        if (missing(error)) return null;
        throw error;
      }
      // as rows of the people's search, so its fail-closed rules (public sources only, a record never verified)
      // apply here as well
      return publicSearchHits(
        (data ?? []).map((r) => ({
          result_kind: "record",
          wine_id: null,
          record_id: r.record_id,
          producer: r.producer,
          name: r.name,
          matched_alias: null,
          wine_type: r.wine_type ?? null,
          country_code: r.country_code ?? null,
          region: r.region ?? null,
          source: "provider",
          verified: false,
          match: "exact",
          score: 0,
          bottles: 0,
          provider_id: r.provider_id,
          provider_name: r.provider_name,
          attribution: r.attribution ?? null,
          license: r.license ?? null,
          license_url: r.license_url ?? null,
          provider_scope: "public",
          modified: r.modified ?? null,
          vintages: r.vintages ?? [],
        })),
      );
    },
  };
}
