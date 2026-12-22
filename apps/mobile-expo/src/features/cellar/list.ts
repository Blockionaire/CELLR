import {
  activeFilterCount,
  applyFilters,
  formatVintage,
  NO_FILTERS,
  normalizeText,
  placeSummary,
  sortItems,
  type CellarFilters,
  type CellarItem,
  type CellarSort,
} from "@cellr/domain";

/**
 * THE CELLAR LIST: search, filters and order, as the web's cellar screen does them
 * (apps/web/src/features/cellar/cellar-screen.tsx), with the domain's own rules (`applyFilters`, `sortItems`, the
 * accent-blind search of `matchesSearch`). The text each wine is found by is normalised once per answer, not per
 * keystroke, so typing stays quick with several hundred wines.
 */
export interface ListChoice {
  query: string;
  filters: CellarFilters;
  sort: CellarSort;
}

export const START: ListChoice = { query: "", filters: NO_FILTERS, sort: "recent" };

/** Each wine's searchable text, normalised: producer, name, year, region, country (in words) and its places. */
export type SearchIndex = ReadonlyMap<string, string>;

export function searchIndex(
  items: readonly CellarItem[],
  countryName: (code: string | null) => string | null,
): SearchIndex {
  return new Map(
    items.map((item) => [
      item.vintageId,
      normalizeText(
        [
          item.producer,
          item.wineName,
          formatVintage(item.year),
          item.region ?? "",
          countryName(item.countryCode) ?? "",
          ...item.places,
        ].join(" "),
      ),
    ]),
  );
}

/** The words typed, normalised as the index is (the domain's `matchesSearch`, split once). */
const words = (query: string) => normalizeText(query).split(" ").filter(Boolean);

/** What the list shows: the wines that match the search and every filter, in the chosen order. */
export function visibleItems(
  items: readonly CellarItem[],
  index: SearchIndex,
  choice: ListChoice,
): CellarItem[] {
  const typed = words(choice.query);
  const found =
    typed.length === 0
      ? items
      : items.filter((item) => {
          const text = index.get(item.vintageId) ?? "";
          return typed.every((word) => text.includes(word));
        });
  return sortItems(applyFilters(found, choice.filters), choice.sort);
}

/** The count on the Filter button: every filter choice, and a sort other than the server's own order. */
export const activeChoices = (choice: ListChoice): number =>
  activeFilterCount(choice.filters) + (choice.sort === "recent" ? 0 : 1);

export const isNarrowed = (choice: ListChoice): boolean =>
  choice.query.trim() !== "" || activeFilterCount(choice.filters) > 0;

export const toggle = <T extends string>(list: readonly T[], value: T): T[] =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

/** One filter that is narrowing the list, as a chip with a way to take it off. */
export type FilterChip =
  | { group: "favorites" }
  | { group: "types" | "countries" | "places" | "bands" | "drink"; value: string };

/** The active filters as chips, in the web's order: favourites, type, country, place, drink, vintage. */
export function filterChips(filters: CellarFilters): FilterChip[] {
  return [
    ...(filters.favoritesOnly ? [{ group: "favorites" } as const] : []),
    ...filters.types.map((value) => ({ group: "types", value }) as const),
    ...filters.countries.map((value) => ({ group: "countries", value }) as const),
    ...filters.places.map((value) => ({ group: "places", value }) as const),
    ...filters.drink.map((value) => ({ group: "drink", value }) as const),
    ...filters.bands.map((value) => ({ group: "bands", value }) as const),
  ];
}

export function withoutChip(filters: CellarFilters, chip: FilterChip): CellarFilters {
  if (chip.group === "favorites") return { ...filters, favoritesOnly: false };
  const list = filters[chip.group] as readonly string[];
  return { ...filters, [chip.group]: list.filter((v) => v !== chip.value) };
}

/**
 * Where a wine's bottles are, in a line, as the web's cards say it: the first place and how many others ("Wine
 * fridge +1"); `first` null means none has a place yet. Bottles without a place count as one more place.
 */
export function placeLineOf(item: Pick<CellarItem, "places" | "unplaced">): {
  first: string | null;
  more: number;
} {
  return placeSummary(item.places, item.unplaced);
}
