import {
  interactiveFor,
  toSommelierBottle,
  type BottleAnnotation,
  type CellarItem,
  type InteractiveWine,
  type SommelierBottle,
} from "@cellr/domain";

/** What the card tests draw: a wine of the cellar as an answer names it, with the part the app counted for it. */

export const NOW = new Date("2026-12-01T12:00:00.000Z");

export const item = (over: Partial<CellarItem> = {}): CellarItem => ({
  vintageId: "70000001-0000-4000-8000-000000000000",
  wineId: "w1",
  producer: "Antinori",
  wineName: "Tignanello",
  type: "red",
  year: 2018,
  region: "Tuscany",
  countryCode: "IT",
  count: 3,
  places: ["Wijnkast", "Rek A"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: {
    source: "ai",
    reliable: true,
    uncertain: false,
    phase: "peak",
    from: 2024,
    until: 2032,
    urgency: 5,
    yearsUntilOpen: null,
    yearsLeft: 6,
    position: 0.4,
  },
  ...over,
});

export type Serving = NonNullable<BottleAnnotation["serving"]>;

export const SERVING: Serving = {
  tempC: { min: 16, max: 18 },
  fridgeMinutes: 20,
  decant: { kind: "air", minutes: 60 },
  glass: "large-red",
  basis: "style",
  tier: "appellation",
};

/** The card's two props for one cellar item, built the way the service builds them. */
export function cardOf(
  cellarItem: CellarItem,
  serving: Serving | null = null,
): { bottle: SommelierBottle; wine: InteractiveWine } {
  const annotations: BottleAnnotation[] | null = serving && [
    {
      vintageId: cellarItem.vintageId,
      drink: { advice: "unknown", phase: "unknown", from: null, until: null, basis: "style" },
      serving,
      reserved: null,
      where: { places: [], unplaced: 0 },
    },
  ];
  const part = interactiveFor([cellarItem], { annotations, now: NOW })!;
  return { bottle: toSommelierBottle(cellarItem), wine: part.wines[0]! };
}
