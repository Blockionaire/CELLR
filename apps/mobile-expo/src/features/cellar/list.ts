import {
  activeFilterCount,
  addWorth,
  applyFilters,
  cellarSearchIndex,
  DRINK_GROUPS,
  facetsOf,
  NO_FILTERS,
  placeSummary,
  searchCellar,
  sortItems,
  type CellarFilters,
  type CellarItem,
  type CellarSearchIndex,
  type CellarSort,
  type DrinkFilter,
  type DrinkPhase,
  type Facet,
  type WineType,
  type Worth,
} from "@cellr/domain";

/**
 * THE CELLAR LIST: search, filters and order, as the web's cellar screen does them
 * (apps/web/src/features/cellar/cellar-screen.tsx), with the domain's own rules (`applyFilters`, `sortItems`, the
 * accent-blind `searchCellar`, which also looks in the appellation, the grapes and the household's notes). The text
 * each wine is found by is normalised once per answer, not per keystroke, so typing stays quick with several hundred
 * wines.
 */
export interface ListChoice {
  query: string;
  filters: CellarFilters;
  sort: CellarSort;
}

export const START: ListChoice = { query: "", filters: NO_FILTERS, sort: "recent" };

/** Each wine's searchable text, normalised (the domain's `cellarSearchFields`). */
export type SearchIndex = CellarSearchIndex;
export const searchIndex = cellarSearchIndex;

/** What the list shows: the wines that match the search and every filter, in the chosen order. */
export function visibleItems(
  items: readonly CellarItem[],
  index: SearchIndex,
  choice: ListChoice,
): CellarItem[] {
  const found = searchCellar(items, index, choice.query);
  return sortItems(applyFilters(found, choice.filters), choice.sort);
}

/** The chips above the list: the types and the stages of ripeness in this cellar, each with how many wines. */
export interface Strips {
  types: Facet<WineType>[];
  phases: Facet<DrinkPhase>[];
  /** The favourites a tap would show; null when nothing in this cellar is one. */
  favorites: number | null;
}

/**
 * Every type and stage the cellar has keeps its chip, in the same place, whatever else is chosen; its count is how many
 * wines a tap would show with the search and the other filters as they are. So with "Red" on, "Drink soon" counts
 * the reds; the strip a chip is in never narrows its own counts, as its chips add up.
 */
export function stripsOf(
  items: readonly CellarItem[],
  index: SearchIndex,
  choice: Pick<ListChoice, "query" | "filters">,
): Strips {
  const all = facetsOf(items);
  const found = searchCellar(items, index, choice.query);
  const now = {
    types: facetsOf(applyFilters(found, { ...choice.filters, types: [] })).types,
    phases: facetsOf(applyFilters(found, { ...choice.filters, phases: [] })).phases,
  };
  const recount = <T extends string>(
    chips: readonly Facet<T>[],
    counts: readonly Facet<T>[],
  ): Facet<T>[] =>
    chips.map(({ value }) => ({
      value,
      count: counts.find((c) => c.value === value)?.count ?? 0,
    }));
  return {
    types: recount(all.types, now.types),
    phases: recount(all.phases, now.phases),
    favorites: items.some((item) => item.favorite)
      ? applyFilters(found, { ...choice.filters, favoritesOnly: true }).length
      : null,
  };
}

/**
 * The web's three questions ("Ready now", "Drink soon", "Still waiting") as a shortcut to the stages they cover, so
 * that the sheet and the chips above the list are one choice, never two that contradict each other.
 */
export const isQuestion = (phases: readonly DrinkPhase[], question: DrinkFilter): boolean =>
  phases.length === DRINK_GROUPS[question].length &&
  DRINK_GROUPS[question].every((phase) => phases.includes(phase));

export const askQuestion = (phases: readonly DrinkPhase[], question: DrinkFilter): DrinkPhase[] =>
  isQuestion(phases, question) ? [] : [...DRINK_GROUPS[question]];

/** What is shown, in numbers: wines, bottles and what they are worth together (null: this cellar's server says none). */
export interface Shown {
  wines: number;
  bottles: number;
  worth: Worth | null;
  /** How many of the bottles counted in it have the household's own value, and how many an estimate. */
  basis: { own: number; estimated: number } | null;
}

/** Whose values a total of these wines is made of. Null: this cellar's server says no worth. */
export function basisOf(items: readonly CellarItem[]): Shown["basis"] {
  const basis = { own: 0, estimated: 0 };
  for (const { worth } of items) {
    if (!worth) return null;
    basis[worth.own ? "own" : "estimated"] += worth.counted;
  }
  return basis;
}

export const shownOf = (items: readonly CellarItem[]): Shown => ({
  wines: items.length,
  bottles: items.reduce((sum, item) => sum + item.count, 0),
  worth: items.length > 0 ? addWorth(items.map((item) => item.worth)) : null,
  basis: basisOf(items),
});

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
  | { group: "types" | "countries" | "places" | "bands" | "phases"; value: string };

/** The active filters as chips, in the web's order: favourites, type, country, place, ripeness, vintage. */
export function filterChips(filters: CellarFilters): FilterChip[] {
  return [
    ...(filters.favoritesOnly ? [{ group: "favorites" } as const] : []),
    ...filters.types.map((value) => ({ group: "types", value }) as const),
    ...filters.countries.map((value) => ({ group: "countries", value }) as const),
    ...filters.places.map((value) => ({ group: "places", value }) as const),
    ...filters.phases.map((value) => ({ group: "phases", value }) as const),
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
