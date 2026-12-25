import type { SearchHit, SearchState } from "./search";

/**
 * "SEARCH MY WINES" when a scan's suggestions are wrong: what the catalogue search (search.ts) found, as wines to
 * choose. The household's own come first, each group in the order of the search; an external record is left out,
 * because it is no wine of CELLR's: choosing one starts a new wine, and that is the review's own "new wine".
 */
export type OwnWineHit = Extract<SearchHit, { kind: "wine" }>;

/** Of the household, as the search says. Without the search (its list filtered here) that is not known: as it comes. */
export const isOwn = (hit: OwnWineHit): boolean =>
  hit.hit === null || hit.hit.source === "owned" || hit.hit.source === "household";

export type OwnWines = Omit<SearchState, "results"> & { results: OwnWineHit[] };

export function ownWinesFirst(found: SearchState): OwnWines {
  const wines = found.results.filter((hit): hit is OwnWineHit => hit.kind === "wine");
  return {
    ...found,
    results: [...wines.filter(isOwn), ...wines.filter((hit) => !isOwn(hit))],
  };
}

/** What the search starts with: the name the label gave, else its producer. Too short to search: nothing. */
export function searchStart(read: { name?: string | null; producer?: string | null }): string {
  const text = [read.name, read.producer].map((s) => s?.trim() ?? "").find((s) => s.length >= 2);
  return text ?? "";
}
