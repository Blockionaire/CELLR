import type {
  CellarItem,
  ImportLanguage,
  ImportOutcome,
  ImportStatus,
  ScoreScale,
  WijnkelderBackup,
} from "@cellr/domain";
import { fetchRacks } from "./bottles";
import { fetchCellar, fetchMe } from "./cellar";
import { ApiError, type ApiClient, type RequestOptions } from "./client";

/**
 * THE MOVE FROM THE OLD WIJNKELDER APP, on the web's own route (`POST /import/wijnkelder`). The backup is read and
 * slimmed on the phone with the domain's functions (features/import/backup.ts); the server plans it, and writes it
 * only when `dryRun` is false.
 *
 * WHETHER A REAL IMPORT MAY BE SENT AGAIN DEPENDS ON THE SERVER. With migration 0091 it carries a key and is brought over
 * once, however often it is sent, and `importStatus` says what became of it; the dry run's answer says so (`once`).
 * Without it every import adds new bottles and places: then nothing resends it, and after a lost answer the app looks
 * in the cellar first (features/import/flow.ts).
 */

/** The route may work for 60 seconds on a big cellar (its `maxDuration`); a little more, for the way back. */
export const IMPORT_TIMEOUT_MS = 65_000;

export const importWijnkelder = (
  api: ApiClient,
  input: {
    backup: WijnkelderBackup;
    dryRun: boolean;
    scoreScale: ScoreScale | null;
    /** What the lines the import adds to notes are written in: they are kept as text. */
    language: ImportLanguage;
    /** This import's own key, and the earlier import the person chose to add to; only for a server that keeps them. */
    once?: { key: string; again: string | null } | null;
  },
  options: Omit<RequestOptions, "timeoutMs"> = {},
): Promise<ImportOutcome> =>
  api.post<ImportOutcome>(
    "/import/wijnkelder",
    {
      backup: input.backup,
      dryRun: input.dryRun,
      language: input.language,
      ...(input.scoreScale === null ? {} : { scoreScale: input.scoreScale }),
      ...(input.once ? { idempotencyKey: input.once.key } : {}),
      ...(input.once?.again ? { again: input.once.again } : {}),
    },
    { ...options, timeoutMs: IMPORT_TIMEOUT_MS },
  );

/** What stands in one household's cellar now: its bottles, and its places with whether any bottle is in them. */
export interface CellarNow {
  items: readonly CellarItem[];
  places: readonly { id: string; empty: boolean }[];
}

/** Runs `read` for this household, and refuses its answer when another one is active before or after it. */
async function inHousehold<T>(
  api: ApiClient,
  householdId: string,
  read: () => Promise<T>,
): Promise<T> {
  const sure = async () => {
    if ((await fetchMe(api)).activeHouseholdId !== householdId)
      throw new ApiError("HOUSEHOLD_CHANGED", "", false);
  };
  await sure();
  const answer = await read();
  await sure();
  return answer;
}

/** What became of the import sent with this key, into this household. */
export const importStatus = (
  api: ApiClient,
  householdId: string,
  key: string,
): Promise<ImportStatus> =>
  inHousehold(api, householdId, () =>
    api.get<ImportStatus>(`/import/wijnkelder?key=${encodeURIComponent(key)}`),
  );

/**
 * The cellar of THIS household, never of another one. A read does not say for which household it is: the server answers
 * for the person's active one, which may have been switched on the web or another phone since the app last asked. So
 * `GET /me` is read before and after; when either names another household, the look is refused as the server refuses
 * such a write (`HOUSEHOLD_CHANGED`), rather than compared with the wrong cellar.
 */
export async function lookInCellar(api: ApiClient, householdId: string): Promise<CellarNow> {
  const [cellar, racks] = await inHousehold(api, householdId, () =>
    Promise.all([fetchCellar(api), fetchRacks(api)]),
  );
  const places = racks.units.map(({ id, used }) => ({ id, empty: used === 0 }));
  return { items: cellar.items, places };
}
