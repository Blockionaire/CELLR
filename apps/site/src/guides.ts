/** The groups of guides, in the order of the overview page. */
export const GROUPS = [
  ["keep", "When to drink it"],
  ["store", "Storing wine"],
  ["serve", "Opening and serving"],
  ["collect", "Your collection"],
] as const;

export const guideAddress = (id: string) => `/guides/${id}`;

/** "2 January 2027" */
export const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/**
 * What the calculator knows: years after the harvest between which a well-kept bottle is usually at its best. Each line comes
 * from the guide it names, where the sources are. `own`: no published figure found, so it is CELLR's own estimate.
 */
export interface Style {
  id: string;
  name: string;
  group: "Red" | "White" | "Sweet and fortified" | "Champagne";
  from: number;
  until: number;
  guide: string;
  own?: true;
}
export const STYLES: Style[] = [
  ["everyday-red", "Everyday red", "Red", 1, 3, "how-long-does-wine-last"],
  ["bordeaux", "Bordeaux, smaller château", "Red", 5, 10, "when-to-drink-bordeaux"],
  ["bordeaux-cru", "Bordeaux, classed growth", "Red", 10, 25, "when-to-drink-bordeaux"],
  ["burgundy-village", "Red Burgundy, village", "Red", 4, 12, "when-to-drink-burgundy"],
  ["burgundy-premier", "Red Burgundy, premier cru", "Red", 6, 19, "when-to-drink-burgundy"],
  ["burgundy-grand", "Red Burgundy, grand cru", "Red", 10, 30, "when-to-drink-burgundy"],
  ["barolo", "Barolo", "Red", 8, 20, "when-to-drink-barolo"],
  ["brunello", "Brunello di Montalcino", "Red", 10, 30, "when-to-drink-brunello"],
  ["amarone", "Amarone", "Red", 5, 15, "when-to-drink-amarone"],
  ["rioja-reserva", "Rioja Reserva", "Red", 3, 13, "when-to-drink-rioja", true],
  ["rioja-gran", "Rioja Gran Reserva", "Red", 5, 15, "when-to-drink-rioja", true],
  ["chateauneuf", "Châteauneuf-du-Pape", "Red", 3, 15, "when-to-drink-rhone"],
  ["cote-rotie", "Côte-Rôtie", "Red", 5, 15, "when-to-drink-rhone"],
  ["hermitage", "Hermitage", "Red", 5, 20, "when-to-drink-rhone"],
  ["napa", "Napa Cabernet Sauvignon", "Red", 5, 15, "how-long-does-cabernet-age"],
  ["everyday-white", "Everyday white", "White", 1, 3, "how-long-does-white-wine-last"],
  ["rose", "Rosé", "White", 0, 2, "how-long-does-white-wine-last"],
  ["white-village", "White Burgundy, village", "White", 3, 8, "when-to-drink-burgundy"],
  ["white-premier", "White Burgundy, premier cru", "White", 5, 13, "when-to-drink-burgundy"],
  ["white-grand", "White Burgundy, grand cru", "White", 8, 18, "when-to-drink-burgundy"],
  ["riesling", "Dry German Riesling, estate", "White", 1, 10, "when-to-drink-riesling"],
  ["riesling-gg", "Riesling Grosses Gewächs", "White", 5, 25, "when-to-drink-riesling"],
  ["champagne", "Vintage Champagne", "Champagne", 10, 20, "how-long-does-champagne-last"],
  ["sauternes", "Sauternes", "Sweet and fortified", 5, 40, "how-long-does-sauternes-last"],
  ["port-lbv", "Unfiltered LBV port", "Sweet and fortified", 5, 15, "how-long-does-port-last"],
  ["port-quinta", "Single-quinta port", "Sweet and fortified", 10, 30, "how-long-does-port-last"],
  ["port", "Vintage port", "Sweet and fortified", 15, 40, "how-long-does-port-last"],
].map(([id, name, group, from, until, guide, own]) => ({
  id,
  name,
  group,
  from,
  until,
  guide,
  own,
})) as Style[];
