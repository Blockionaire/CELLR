import type { CellrExport } from "@cellr/domain";
import type { ApiClient } from "./client";

/** `GET /export`: a readable copy of everything the active household keeps, with the person's own stars and wishes. */
export const fetchExport = (api: ApiClient): Promise<CellrExport> =>
  api.get<CellrExport>("/export");
