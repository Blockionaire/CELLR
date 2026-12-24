import type { ImportOutcome, ScoreScale, WijnkelderBackup } from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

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

/** The most the slimmed backup may come to: the web's own limit (features/import/import-screen.tsx there). */
export const MAX_IMPORT_LENGTH = 3.5 * 1024 * 1024;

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
