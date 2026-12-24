import type { CellarItem, ImportOutcome, ScoreScale, WijnkelderBackup } from "@cellr/domain";
import { fetchRacks } from "./bottles";
import { fetchCellar, fetchMe } from "./cellar";
import { ApiError, type ApiClient, type RequestOptions } from "./client";

/**
 * THE MOVE FROM THE OLD WIJNKELDER APP, on the web's own route (`POST /import/wijnkelder`). The backup is read and
 * slimmed on the phone with the domain's functions (features/import/backup.ts); the server plans it, and writes it
 * only when `dryRun` is false.
 *
 * A REAL IMPORT IS NOT SAFE TO SEND AGAIN: the route has no idempotency key and always adds new bottles and places.
 * So nothing here or in the client resends it, and after a lost answer the app looks in the cellar first
 * (features/import/flow.ts).
 */

/** The route may work for 60 seconds on a big cellar (its `maxDuration`); a little more, for the way back. */
export const IMPORT_TIMEOUT_MS = 65_000;

export const importWijnkelder = (
  api: ApiClient,
  input: { backup: WijnkelderBackup; dryRun: boolean; scoreScale: ScoreScale | null },
  options: Omit<RequestOptions, "timeoutMs"> = {},
): Promise<ImportOutcome> =>
  api.post<ImportOutcome>(
    "/import/wijnkelder",
    {
      backup: input.backup,
      dryRun: input.dryRun,
      ...(input.scoreScale === null ? {} : { scoreScale: input.scoreScale }),
    },
    { ...options, timeoutMs: IMPORT_TIMEOUT_MS },
  );

/** What stands in one household's cellar now: its bottles, and its places with whether any bottle is in them. */
export interface CellarNow {
  items: readonly CellarItem[];
  places: readonly { id: string; empty: boolean }[];
}

/**
 * The cellar of THIS household, never of another one. A read does not say for which household it is: the server answers
 * for the person's active one, which may have been switched on the web or another phone since the app last asked. So
 * `GET /me` is read before and after; when either names another household, the look is refused as the server refuses
 * such a write (`HOUSEHOLD_CHANGED`), rather than compared with the wrong cellar.
 */
export async function lookInCellar(api: ApiClient, householdId: string): Promise<CellarNow> {
  const sure = async () => {
    if ((await fetchMe(api)).activeHouseholdId !== householdId)
      throw new ApiError("HOUSEHOLD_CHANGED", "", false);
  };
  await sure();
  const [cellar, racks] = await Promise.all([fetchCellar(api), fetchRacks(api)]);
  await sure();
  const places = racks.units.map(({ id, used }) => ({ id, empty: used === 0 }));
  return { items: cellar.items, places };
}
