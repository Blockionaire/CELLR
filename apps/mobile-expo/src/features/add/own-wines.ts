import {
  normalizeText,
  type CellarItem,
  type DraftFields,
  type InCellar,
  type WineSummary,
} from "@cellr/domain";
import { filterWines, type SearchHit, type SearchState } from "./search";

/**
 * "SEARCH MY WINES" when a scan's suggestions are wrong: what the catalogue search (search.ts) found, as wines to
 * choose, together with the household's own cellar as the phone has it. The household's own come first, each group in
 * the order of the search; an external record is left out, because it is no wine of CELLR's: choosing one starts a new
 * wine, and that is the review's own "new wine".
 */
export type OwnWineHit = Extract<SearchHit, { kind: "wine" }>;

/** Of the household, as the search says; without the search (a list filtered here): not the catalogue's. */
export const isOwn = (hit: OwnWineHit): boolean =>
  hit.hit === null
    ? hit.wine.catalog !== true
    : hit.hit.source === "owned" || hit.hit.source === "household";

export type OwnWines = Omit<SearchState, "results"> & { results: OwnWineHit[] };

/** How many of the household's wines stand there before anything is searched (the web's list too). */
export const OWN_AT_REST = 8;

/** The wines in the cellar, one per wine (its vintages together), and how many bottles there are of each. */
export function ownWinesOf(items: readonly CellarItem[]): {
  wines: WineSummary[];
  bottles: ReadonlyMap<string, number>;
} {
  const wines = new Map<string, WineSummary>();
  const bottles = new Map<string, number>();
  for (const item of items) {
    bottles.set(item.wineId, (bottles.get(item.wineId) ?? 0) + item.count);
    if (!wines.has(item.wineId))
      wines.set(item.wineId, {
        id: item.wineId,
        producer: item.producer,
        name: item.wineName,
        type: item.type,
        countryCode: item.countryCode,
        region: item.region,
      });
  }
  return { wines: [...wines.values()], bottles };
}

/**
 * Whether the household has this wine, for the check list. Null when there is no answer to give yet: a new wine
 * without a producer or a name. `near`: how many of theirs it nearly is (scan/review.ts, `nearlyOwn`).
 */
export function inCellarOf(
  wine: Pick<WineSummary, "producer" | "name"> & { id?: string; type: WineSummary["type"] | null },
  own: {
    wines: readonly WineSummary[];
    bottles: ReadonlyMap<string, number>;
    loaded: boolean;
  },
  near = 0,
): InCellar | null {
  if (!wine.producer.trim() || !wine.name.trim()) return null;
  const key = (w: Pick<WineSummary, "producer" | "name">) =>
    `${normalizeText(w.producer)}|${normalizeText(w.name)}`;
  const same = own.wines.filter((w) =>
    wine.id ? w.id === wine.id : w.type === wine.type && key(w) === key(wine),
  );
  const bottles = same.reduce((n, w) => n + (own.bottles.get(w.id) ?? 0), 0);
  if (bottles > 0) return { kind: "has", bottles };
  if (near > 0) return { kind: "near" };
  return { kind: own.loaded ? "new" : "unknown" };
}

/**
 * The wines to choose from now. `own` is the cellar as the phone has it: it answers at once, also while the search is
 * on its way, has to wait or cannot be reached, and no wine in the cellar is missing because the search's short list
 * was full. With nothing typed: the first of them. What an earlier search found is left out as soon as something else
 * is typed: it answers another question.
 */
export function ownWinesFirst(found: SearchState, own: readonly WineSummary[] = []): OwnWines {
  const wines =
    found.status === "ready"
      ? found.results.filter((hit): hit is OwnWineHit => hit.kind === "wine")
      : [];
  const known = new Set(wines.map((hit) => hit.wine.id));
  const here: OwnWineHit[] =
    found.status === "idle"
      ? own.slice(0, OWN_AT_REST).map((wine) => ({ kind: "wine", wine, hit: null }))
      : filterWines(own, found.input).filter(
          (hit): hit is OwnWineHit => hit.kind === "wine" && !known.has(hit.wine.id),
        );
  return {
    ...found,
    results: [...wines.filter(isOwn), ...here, ...wines.filter((hit) => !isOwn(hit))],
  };
}

/**
 * What the search starts with, as on the web: the producer the label gave, else the name. The producer shows all the
 * household has of it, also when the wine's name was misread. Too short to search: nothing.
 */
export function searchStart(read: { name?: string | null; producer?: string | null }): string {
  const text = [read.producer, read.name].map((s) => s?.trim() ?? "").find((s) => s.length >= 2);
  return text ?? "";
}

/**
 * None of them: the new wine's fields as they were, never overwritten by a search. Only where there was nothing yet
 * (the label was not read) what was searched for becomes the name, as in adding by hand.
 */
export function fieldsAfterSearch(fields: DraftFields, typed: string): DraftFields {
  const empty = !fields.producer.trim() && !fields.name.trim();
  return empty && typed.trim() ? { ...fields, name: typed.trim() } : fields;
}
