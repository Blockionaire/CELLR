import "server-only";
import { DomainError, isDomainError } from "@cellr/domain";
import { mapLimit } from "./catalogue-groups";
import type { CellarRepository, WantedVintage } from "./types";

/**
 * The most years one import adds to the shared catalogue: what a real cellar has of wines whose year is not listed yet,
 * and not much for a file made to fill the catalogue. There is no budget per day beside it: docs/OPEN-SIGNUP.md §5.
 */
export const NEW_YEARS = 150;
const PARALLEL = 6;

/** The same years the catalogue's own step takes (`catalog_vintage`): up to next year, or none. */
const plausible = (year: number | null) =>
  year === null || (year >= 1800 && year <= new Date().getFullYear() + 1);

/**
 * The vintages of wines an import found in the shared catalogue. A year the catalogue does not list is asked of the
 * server's narrow step, one by one, exactly as when a person adds a bottle of that wine (`vintageOf` in service.ts):
 * nobody writes the catalogue otherwise. Only for an import that was confirmed; a dry run never comes here.
 *
 * `own`: the catalogue wines of which a year is refused, is over the most, or cannot be asked for because the step is not
 * in the database. They come in as the household's own wine, with every year of them, so that one odd year never refuses
 * a whole cellar. That is for good, so anything else that goes wrong refuses the import, to be tried again.
 */
export async function catalogueVintages<W extends WantedVintage>(
  repo: Pick<CellarRepository, "findVintages" | "catalogVintage">,
  wanted: readonly W[],
): Promise<{ ids: Map<W, string>; own: Set<string> }> {
  const ids = new Map<W, string>();
  const own = new Set<string>();
  const listed = await repo.findVintages(wanted);
  const unlisted = new Map<string, W[]>();
  for (const [i, w] of wanted.entries()) {
    const id = listed[i];
    if (id) ids.set(w, id);
    else unlisted.set(w.wineId, [...(unlisted.get(w.wineId) ?? []), w]);
  }

  const asked: W[] = [];
  for (const [wineId, years] of unlisted) {
    if (asked.length + years.length > NEW_YEARS || !years.every((w) => plausible(w.year)))
      own.add(wineId);
    else asked.push(...years);
  }
  let absent = false;
  await mapLimit(asked, PARALLEL, async (w) => {
    if (own.has(w.wineId)) return;
    if (!absent)
      try {
        const id = await repo.catalogVintage(w.wineId, w.year);
        if (id) return void ids.set(w, id);
        absent = true; // the step is not in the database
      } catch (error) {
        if (!isDomainError(error) || !["FORBIDDEN", "VALIDATION"].includes(error.code))
          throw new DomainError("INTERNAL", undefined, { retryable: true, cause: error });
      }
    own.add(w.wineId);
  });
  return { ids, own };
}
