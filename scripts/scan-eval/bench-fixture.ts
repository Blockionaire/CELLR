import type { CatalogSearchHit, WineSummary } from "@cellr/domain";
import type { BenchCatalog, Route, Truth } from "./bench-core";

/**
 * SYNTHETIC labels for `pnpm scan:bench --synthetic`: fictitious wines, drawn as plain text on a plain background by
 * the benchmark itself. They exist to time the pipeline (photo processing, OCR cold and warm, lookups, decision) and
 * to show the routes the rules take on known cases. They are NOT label photographs and say NOTHING about recognition
 * accuracy on real bottles (REAL_LABEL_VALIDATION_PENDING): a real run uses the owner's own consented photos.
 */

const wine = (id: string, over: Partial<WineSummary>): WineSummary => ({
  id,
  producer: "",
  name: "",
  type: "red",
  countryCode: null,
  region: null,
  ...over,
});
const record = (id: string, over: Partial<CatalogSearchHit>): CatalogSearchHit => ({
  kind: "record",
  wineId: null,
  recordId: id,
  producer: "",
  name: "",
  matchedAlias: null,
  type: "red",
  countryCode: null,
  region: null,
  source: "provider",
  verified: false,
  match: "exact",
  bottles: 0,
  provider: {
    id: "synthetic",
    name: "Synthetic Source",
    license: "CC BY 4.0",
    licenseUrl: null,
    attribution: "Synthetic test data",
    scope: "public",
    modified: false,
  },
  vintages: [],
  ...over,
});

export const SYNTHETIC_CATALOG: BenchCatalog = {
  wines: [
    wine("c-exemple", {
      producer: "Domaine Fictif",
      name: "Cuvée Exemple",
      countryCode: "FR",
      catalog: true,
      aliases: [],
    }),
    wine("c-bulles", {
      producer: "Maison Imaginaire",
      name: "Brut Tradition",
      type: "sparkling",
      countryCode: "FR",
      catalog: true,
      aliases: [],
    }),
    // the household's own wine
    wine("own-huis", { producer: "Weingut Erdacht", name: "Riesling Trocken", type: "white" }),
  ],
  records: [
    record("r-lejana", {
      producer: "Bodegas Ficticias",
      name: "Viña Lejana Crianza",
      countryCode: "ES",
      vintages: [2018, 2019],
    }),
    record("r-norte", { producer: "Quinta Inventada", name: "Encosta Norte", countryCode: "PT" }),
    // a red and a white of one name: never one of them by itself
    record("r-gemelo-tinto", {
      producer: "Cantina Supposta",
      name: "Colle Alto",
      countryCode: "IT",
    }),
    record("r-gemelo-bianco", {
      producer: "Cantina Supposta",
      name: "Colle Alto",
      type: "white",
      countryCode: "IT",
    }),
    record("r-sola", { producer: "Bodegas Ficticias", name: "Viña Sola", countryCode: "ES" }),
  ],
};

export type Condition = "clean" | "glare" | "tilted" | "blurred" | "small";

export interface SyntheticLabel {
  file: string;
  lines: string[];
  condition: Condition;
  truth: Truth;
  /** The route a careful reading of the rules gives (baseline, new). */
  expect: { baseline: Route; new: Route };
}

const L = (
  file: string,
  lines: string[],
  truth: Truth,
  expect: SyntheticLabel["expect"],
  condition: Condition = "clean",
): SyntheticLabel => ({ file, lines, condition, truth, expect });

const both = (r: Route) => ({ baseline: r, new: r });
const recordOnly = { baseline: "vision", new: "record" } as const;

export const SYNTHETIC_LABELS: SyntheticLabel[] = [
  // a CELLR catalogue wine, named exactly
  L(
    "c-exemple-2018",
    ["DOMAINE FICTIF", "Cuvée Exemple", "2018", "Appellation Contrôlée"],
    { producer: "Domaine Fictif", wine: "Cuvée Exemple", vintage: 2018 },
    both("text"),
  ),
  L(
    "c-bulles-nv",
    ["MAISON IMAGINAIRE", "Brut Tradition", "Champagne"],
    { producer: "Maison Imaginaire", wine: "Brut Tradition", vintage: null },
    both("text"),
  ),
  // a near-twin vintage: two years printed, so no year is proposed
  L(
    "c-exemple-two-years",
    ["DOMAINE FICTIF", "Cuvée Exemple", "2016", "Médaille 2019"],
    { producer: "Domaine Fictif", wine: "Cuvée Exemple", vintage: 2016 },
    both("text"),
  ),
  // a source's record (X-Wines-like), nobody in CELLR has it yet
  L(
    "r-lejana-2019",
    ["BODEGAS FICTICIAS", "Viña Lejana Crianza", "2019", "Rioja"],
    { producer: "Bodegas Ficticias", wine: "Viña Lejana Crianza", vintage: 2019 },
    recordOnly,
  ),
  L(
    "r-norte-no-year",
    ["QUINTA INVENTADA", "Encosta Norte", "Douro"],
    { producer: "Quinta Inventada", wine: "Encosta Norte", vintage: 2020 },
    recordOnly,
  ),
  L(
    "r-sola-2021",
    ["BODEGAS FICTICIAS", "Viña Sola", "2021"],
    { producer: "Bodegas Ficticias", wine: "Viña Sola", vintage: 2021 },
    recordOnly,
  ),
  // near twins: never the plain record for a reserve, never one colour of a pair
  L(
    "r-lejana-reserva",
    ["BODEGAS FICTICIAS", "Viña Lejana Crianza", "Gran Reserva", "2015"],
    { producer: "Bodegas Ficticias", wine: "Viña Lejana Crianza Gran Reserva", vintage: 2015 },
    both("vision"),
  ),
  L(
    "r-gemelo",
    ["CANTINA SUPPOSTA", "Colle Alto", "2020"],
    { producer: "Cantina Supposta", wine: "Colle Alto", vintage: 2020 },
    both("vision"),
  ),
  // a colour word that contradicts the only record
  L(
    "r-lejana-blanco",
    ["BODEGAS FICTICIAS", "Viña Lejana Crianza", "Blanco", "2022"],
    { producer: "Bodegas Ficticias", wine: "Viña Lejana Crianza Blanco", vintage: 2022 },
    both("vision"),
  ),
  // the household's own wine: CELLR first, through the model and the resolver
  L(
    "own-riesling",
    ["WEINGUT ERDACHT", "Riesling Trocken", "2022"],
    { producer: "Weingut Erdacht", wine: "Riesling Trocken", vintage: 2022 },
    both("vision"),
  ),
  // a wine nobody knows
  L(
    "unknown",
    ["CHÂTEAU NULLEPART", "Grand Vin", "2017"],
    { producer: "Château Nullepart", wine: "Grand Vin", vintage: 2017 },
    both("vision"),
  ),
  // a back label: fine print, the names inside sentences only
  L(
    "back-label",
    [
      "Produced and bottled by Bodegas Ficticias",
      "for the Viña Lejana Crianza estate",
      "Contains sulphites",
    ],
    { producer: "Bodegas Ficticias", wine: "Viña Lejana Crianza", vintage: null },
    both("vision"),
  ),
  // harder captures of the same record
  L(
    "r-lejana-glare",
    ["BODEGAS FICTICIAS", "Viña Lejana Crianza", "2018", "Rioja"],
    { producer: "Bodegas Ficticias", wine: "Viña Lejana Crianza", vintage: 2018 },
    recordOnly,
    "glare",
  ),
  L(
    "r-lejana-tilted",
    ["BODEGAS FICTICIAS", "Viña Lejana Crianza", "2019"],
    { producer: "Bodegas Ficticias", wine: "Viña Lejana Crianza", vintage: 2019 },
    recordOnly,
    "tilted",
  ),
  L(
    "c-exemple-blurred",
    ["DOMAINE FICTIF", "Cuvée Exemple", "2020"],
    { producer: "Domaine Fictif", wine: "Cuvée Exemple", vintage: 2020 },
    both("text"),
    "blurred",
  ),
  L(
    "r-norte-small",
    ["QUINTA INVENTADA", "Encosta Norte", "2017"],
    { producer: "Quinta Inventada", wine: "Encosta Norte", vintage: 2017 },
    recordOnly,
    "small",
  ),
];
