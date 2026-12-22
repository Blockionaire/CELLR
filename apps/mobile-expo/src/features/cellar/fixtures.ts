import type { BottleView, CellarItem, DrinkSummary, VintageDetail } from "@cellr/domain";

/** Test data for the cellar's plain modules: made-up wines, no person's data. */

export const DRINK: DrinkSummary = {
  phase: "unknown",
  from: null,
  until: null,
  urgency: 0,
  yearsUntilOpen: null,
  yearsLeft: null,
  position: null,
  source: "estimate",
  reliable: false,
  uncertain: false,
};

export const item = (overrides: Partial<CellarItem> = {}): CellarItem => ({
  vintageId: "v-1",
  wineId: "w-1",
  producer: "Domaine Fictif",
  wineName: "Cuvée Alpha",
  type: "red",
  year: 2019,
  region: "Bordeaux",
  countryCode: "FR",
  count: 1,
  places: [],
  unplaced: 1,
  image: null,
  favorite: false,
  rating: null,
  drink: DRINK,
  ...overrides,
});

export const bottle = (overrides: Partial<BottleView> = {}): BottleView => ({
  id: "b-1",
  status: "in_cellar",
  locationId: null,
  locationLabel: null,
  row: null,
  col: null,
  priceCents: null,
  currency: null,
  purchasedAt: null,
  addedAt: "2026-11-01T10:00:00Z",
  openedAt: null,
  ...overrides,
});

export const detail = (overrides: Partial<VintageDetail> = {}): VintageDetail => ({
  vintageId: "v-1",
  drink: DRINK,
  wine: {
    id: "w-1",
    producer: "Domaine Fictif",
    name: "Cuvée Alpha",
    type: "red",
    countryCode: "FR",
    region: "Bordeaux",
    appellation: null,
    favorite: false,
  },
  year: 2019,
  image: null,
  backImage: null,
  bottles: [],
  opened: [],
  tastings: [],
  averagePriceCents: null,
  currency: null,
  ...overrides,
});
