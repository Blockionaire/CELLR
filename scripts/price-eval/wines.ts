/**
 * The 30 wines of the test: well-known labels anyone can buy, chosen for the test. Nobody's cellar: no wine, vintage or
 * price here comes from a user. The three groups are the three kinds of trouble: supermarket wines (many shops, mostly
 * the current vintage only), wines from a wine shop, and classics (older vintages, auctions).
 */
export interface EvalWine {
  id: string;
  group: "supermarket" | "wine shop" | "classic";
  producer: string;
  wine: string;
  /** Null for a wine without a vintage. */
  year: number | null;
  region: string;
  country: string;
}

const wine = (
  group: EvalWine["group"],
  producer: string,
  name: string,
  year: number | null,
  region: string,
  country: string,
): EvalWine => ({
  id: `${producer} ${name} ${year ?? "nv"}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, ""),
  group,
  producer,
  wine: name,
  year,
  region,
  country,
});

export const WINES: readonly EvalWine[] = [
  wine("supermarket", "Campo Viejo", "Rioja Reserva", 2019, "Rioja", "ES"),
  wine(
    "supermarket",
    "Concha y Toro",
    "Casillero del Diablo Cabernet Sauvignon",
    2023,
    "Central Valley",
    "CL",
  ),
  wine("supermarket", "Oyster Bay", "Sauvignon Blanc", 2024, "Marlborough", "NZ"),
  wine("supermarket", "Mateus", "Rosé", null, "Portugal", "PT"),
  wine("supermarket", "Jacob's Creek", "Classic Shiraz", 2022, "South Eastern Australia", "AU"),
  wine("supermarket", "Freixenet", "Cordon Negro Brut", null, "Cava", "ES"),
  wine("supermarket", "Torres", "Viña Sol", 2023, "Catalunya", "ES"),
  wine("supermarket", "Masi", "Campofiorin", 2020, "Veneto", "IT"),
  wine("supermarket", "Baron Philippe de Rothschild", "Mouton Cadet Rouge", 2021, "Bordeaux", "FR"),
  wine("supermarket", "Santa Cristina", "Rosso Toscana", 2022, "Tuscany", "IT"),
  wine("wine shop", "E. Guigal", "Côtes du Rhône Rouge", 2020, "Rhône", "FR"),
  wine("wine shop", "Trimbach", "Riesling", 2021, "Alsace", "FR"),
  wine("wine shop", "Cloudy Bay", "Sauvignon Blanc", 2024, "Marlborough", "NZ"),
  wine("wine shop", "Planeta", "Chardonnay", 2022, "Sicily", "IT"),
  wine("wine shop", "CVNE", "Imperial Reserva", 2018, "Rioja", "ES"),
  wine("wine shop", "Quinta do Crasto", "Douro Superior", 2021, "Douro", "PT"),
  wine("wine shop", "Dr. Loosen", "Blue Slate Riesling Kabinett", 2022, "Mosel", "DE"),
  wine("wine shop", "Marqués de Murrieta", "Reserva", 2019, "Rioja", "ES"),
  wine("wine shop", "Allegrini", "Palazzo della Torre", 2020, "Veneto", "IT"),
  wine("wine shop", "Louis Jadot", "Bourgogne Pinot Noir", 2021, "Burgundy", "FR"),
  wine("classic", "Château Margaux", "Pavillon Rouge", 2015, "Margaux", "FR"),
  wine("classic", "Château Lynch-Bages", "Grand Cru Classé", 2016, "Pauillac", "FR"),
  wine("classic", "Château Cos d'Estournel", "Grand Cru Classé", 2010, "Saint-Estèphe", "FR"),
  wine("classic", "Château d'Yquem", "Sauternes", 2015, "Sauternes", "FR"),
  wine("classic", "Marchesi Antinori", "Tignanello", 2019, "Tuscany", "IT"),
  wine("classic", "Tenuta San Guido", "Sassicaia", 2018, "Bolgheri", "IT"),
  wine("classic", "Vega Sicilia", "Valbuena 5º", 2018, "Ribera del Duero", "ES"),
  wine("classic", "Dom Pérignon", "Brut", 2013, "Champagne", "FR"),
  wine("classic", "Bollinger", "Special Cuvée", null, "Champagne", "FR"),
  wine("classic", "Penfolds", "Bin 389 Cabernet Shiraz", 2019, "South Australia", "AU"),
];

/**
 * The order both prompts are asked in: one of each kind in turn, the same every time. So whatever the money leaves room
 * for is a mix, and nobody picks the wines.
 */
export const IN_ORDER: readonly EvalWine[] = WINES.slice(0, 10).flatMap((_, i) => [
  WINES[i]!,
  WINES[i + 10]!,
  WINES[i + 20]!,
]);
