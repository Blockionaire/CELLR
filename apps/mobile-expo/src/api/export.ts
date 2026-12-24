import type { CellrExport } from "@cellr/domain";
import type { ApiClient } from "./client";

/** The route may work for 60 seconds on a big cellar (its `maxDuration`); a little more, for the way back. */
export const EXPORT_TIMEOUT_MS = 65_000;

/** `GET /export`: a readable copy of everything the active household keeps, with the person's own stars and wishes. */
export const fetchExport = (api: ApiClient): Promise<CellrExport> =>
  api.get<CellrExport>("/export", { timeoutMs: EXPORT_TIMEOUT_MS });
