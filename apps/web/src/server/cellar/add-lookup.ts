import "server-only";
import type { AddBottlesResult, KnownAdd } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { mapDbError } from "@/server/db/errors";
import type { BottleAddAnswer } from "./repository";
import type { CellarRepository } from "./types";

/**
 * WHICH ADDS ALREADY WENT THROUGH (Scanner 2.0 hardening): for a list of idempotency keys of `POST /bottles`, the
 * ones whose bottles are in, each with what was added.
 *
 * A device that picks a batch up again asks this once. A photo whose bottles went in just before the tab closed is
 * stored on the device as "to review": sending the add again would be harmless (the key answers with the first
 * result), but until then the person looks at a wine "to add" that is already in the cellar. With this answer the
 * batch shows it as added.
 *
 * Reads only, as the signed-in person: `public.bottle_adds_known` checks membership of the household itself, and the
 * bottles are read back under row-level security. Nothing here adds, changes or spends anything.
 */

/** The stored answers behind the keys: only the known ones. Null when the database step has not been taken. */
export interface KnownAddKeys {
  known(
    householdId: string,
    keys: readonly string[],
  ): Promise<Array<{ key: string; answer: BottleAddAnswer }> | null>;
}

const whole = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;

/** Reads a stored answer (bottle ids and placement numbers); one that is not shaped as expected is not known. */
function answerOf(raw: unknown): BottleAddAnswer | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const placed = whole(r.placed);
  const unplaced = whole(r.unplaced);
  if (!Array.isArray(r.bottleIds) || !r.bottleIds.every((id) => typeof id === "string"))
    return null;
  if (placed === null || unplaced === null) return null;
  const row = whole(r.firstRow);
  const col = whole(r.firstCol);
  return {
    bottleIds: r.bottleIds as string[],
    placed,
    unplaced,
    firstSlot: row !== null && col !== null && row >= 1 && col >= 1 ? { row, col } : null,
  };
}

/** Run as the signed-in person: the database function answers for their own household only. */
export function createKnownAddKeys(db: Db): KnownAddKeys {
  return {
    async known(householdId, keys) {
      const { data, error } = await db.rpc("bottle_adds_known", {
        p_household: householdId,
        p_keys: [...keys],
      });
      if (error) {
        // the function is not there: this deployment adds the plain way and knows no keys
        if (error.code === "PGRST202" || error.code === "42883") return null;
        throw mapDbError(error);
      }
      if (!Array.isArray(data)) return [];
      return data.flatMap((entry) => {
        const row = entry as { key?: unknown; result?: unknown } | null;
        const answer = answerOf(row?.result);
        return row && typeof row.key === "string" && answer ? [{ key: row.key, answer }] : [];
      });
    },
  };
}

export interface AddLookupDeps {
  keys: KnownAddKeys;
  /** Reads the added bottles back (the cellar repository, as the signed-in person). */
  repo: Pick<CellarRepository, "getBottleVintage" | "getVintage">;
  householdId: () => Promise<string>;
}

export function createAddLookup(deps: AddLookupDeps) {
  /**
   * What an add put in the cellar, read back from its bottles as they are now: the wine, the year and the place
   * they really got. The same reading as a repeated `POST /bottles` with a changed request gives
   * (server/cellar/service.ts `asAdded`). Null when the bottles can no longer be read (removed since).
   */
  const asAdded = async (
    householdId: string,
    answer: BottleAddAnswer,
  ): Promise<AddBottlesResult | null> => {
    const firstId = answer.bottleIds[0];
    const vintageId = firstId ? await deps.repo.getBottleVintage(householdId, firstId) : null;
    const found = vintageId ? await deps.repo.getVintage(householdId, vintageId) : null;
    if (!found) return null;
    const { id, producer, name, type, countryCode, region, catalog, aliases } = found.wine;
    const ids = new Set(answer.bottleIds);
    const placeLabel =
      found.bottles.find((b) => ids.has(b.id) && b.locationLabel !== null)?.locationLabel ?? null;
    return {
      wine: {
        id,
        producer,
        name,
        type,
        countryCode,
        region,
        ...(catalog ? { catalog } : {}),
        ...(aliases ? { aliases } : {}),
      },
      vintageId: found.vintageId,
      year: found.year,
      bottleIds: answer.bottleIds,
      placed: answer.placed,
      unplaced: answer.unplaced,
      placeLabel,
      ...(answer.firstSlot ? { firstSlot: answer.firstSlot } : {}),
      replayed: true,
    };
  };

  return {
    /**
     * Of these keys, the ones whose bottles are already in (in the order asked), each with what was added. A key
     * that is not known is left out: never used, its add failed, or it is older than the 30 days keys are kept.
     * Empty when this deployment keeps no keys.
     */
    async lookup(keys: readonly string[]): Promise<KnownAdd[]> {
      const unique = [...new Set(keys)];
      if (unique.length === 0) return [];
      const householdId = await deps.householdId();
      const known = await deps.keys.known(householdId, unique);
      if (!known) return [];
      const byKey = new Map(known.map((k) => [k.key, k.answer]));
      const adds: KnownAdd[] = [];
      for (const key of unique) {
        const answer = byKey.get(key);
        if (answer) adds.push({ key, result: await asAdded(householdId, answer) });
      }
      return adds;
    },
  };
}

export type AddLookupService = ReturnType<typeof createAddLookup>;
