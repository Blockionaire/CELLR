import { normalizeText } from "./cellar";
import type { StorageStructure, StorageZone } from "./storage-config";
import { STORAGE_TEMPLATES, type StorageTemplateId } from "./storage-templates";

/**
 * READY-MADE LAYOUTS OF WINE FRIDGES: someone who makes a new wine fridge picks its brand and model, and the shelves,
 * spots and zones are filled in; everything can still be changed before it is saved.
 *
 * FACTS ONLY, from the makers' own product pages and manuals, each with where it was read and when. What a maker does
 * not state is not guessed: a model whose bottles per shelf are not stated or drawn with numbers is not in the list,
 * and where a maker contradicts itself the person is told what to check (`check`). No pictures, texts or logos are
 * taken. The brand names are here only to say which fridge a layout fits: CELLR has no tie with these makers.
 *
 * HOW A FRIDGE BECOMES A GRID: a place is shelves × spots, every shelf equally wide, and a real fridge is not. So one
 * row of the grid is ONE ROW OF BOTTLES as the maker's loading plan shows them from the front, top to bottom; a shelf
 * with two layers is two rows. The width is the widest row's, so a narrower row has spots the fridge does not have:
 * `spareSpots` counts them, and the form says so. Counts are for Bordeaux bottles of 0.75 l, as the makers count.
 *
 * TO ADD ONE: read the maker's loading plan, write the rows, and run fridge-models.test.ts: the rows must add up to
 * the stated number of bottles, and fit the template's limits.
 */

export const FRIDGE_BRANDS = [
  "Caso",
  "Climadiff",
  "EuroCave",
  "Haier",
  "La Sommelière",
  "Liebherr",
] as const;
export type FridgeBrand = (typeof FRIDGE_BRANDS)[number];

/** Something the person must check on their own fridge, because the maker's own papers do not agree on it. */
export type FridgeCheck = "shelves";

export interface FridgeSource {
  /** `product`: the maker's product page or data sheet. `plan`: its loading plan or manual, with the bottles per row. */
  kind: "product" | "plan";
  url: string;
  /** The maker's own document, read at a shop because the maker's site does not offer it. */
  copyAtShop?: true;
}

export interface FridgeModel {
  id: string;
  brand: FridgeBrand;
  /** The model as it is on the type plate, with the range's name in front where the maker sells it by that name. */
  model: string;
  /** Other numbers it is sold under (an article number), for searching only. */
  alsoKnownAs?: readonly string[];
  /** The number of Bordeaux bottles of 0.75 l the maker states. */
  bottles: number;
  /**
   * The number of shelves the maker states. The bottom of the cabinet (of each zone) can hold bottles too: most makers
   * do not count it; Liebherr counts every level bottles lie on.
   */
  shelves: number;
  /**
   * Top zone first. `levels`: every shelf (or the bottom) of the zone, top to bottom, as its rows of bottles, top to
   * bottom. `bottles`: what the maker states for this zone, where it does.
   */
  zones: readonly { bottles?: number; levels: readonly (readonly number[])[] }[];
  sources: readonly FridgeSource[];
  /** The day the sources were read (ISO). */
  checkedOn: string;
  check?: readonly FridgeCheck[];
}

const READ = "2026-12-28";
const product = (url: string): FridgeSource => ({ kind: "product", url });
const plan = (url: string): FridgeSource => ({ kind: "plan", url });
const planAtShop = (url: string): FridgeSource => ({ kind: "plan", url, copyAtShop: true });

const SOMMELIERE = "https://nl.lasommeliere.com/en-gb/wine-cellars/";
const sommelierePlan = (id: number) =>
  plan(
    `https://nl.lasommeliere.com/en-gb/index.php?controller=attachment&id_attachment=${String(id)}`,
  );
const CLIMADIFF = "https://nl.climadiff.com/en-gb/wine-cellars/";
const climadiffPlan = (id: number) =>
  plan(
    `https://nl.climadiff.com/en-gb/index.php?controller=attachment&id_attachment=${String(id)}`,
  );
const EUROCAVE = "https://eurocave.nl/en/wp-content/uploads/";
const EUROCAVE_COMPACT = plan(`${EUROCAVE}2024/01/ec-compact-user-manual-notice-6l-0723-md.pdf`);
const EUROCAVE_PURE = plan(`${EUROCAVE}2024/01/ec-pure-user-manual-notice-0623-7l-md.pdf`);
const CASO = "https://caso-design.de/";
const LIEBHERR = "https://www.liebherr.com/";
const LIEBHERR_FILES = "https://assets-cdn.liebherr.com/";
const LIEBHERR_WINE_2019 = product(
  "https://home.liebherr.com/media/hau/brochures/household-appliances/nl-nl/pdf/liebherr-download-nl-nl-wine-2019.pdf",
);
const LIEBHERR_EWT = plan(
  `${LIEBHERR_FILES}versions/bdd89dd6-af39-4a59-848a-ac5e0826ac2b/original`,
);
const HAIER = "https://www.haier-europe.com/";
const HAIER_DUAL = planAtShop("https://media.hornbach.de/hb/ownersmanual/as.90349217.pdf");
const HAIER_SINGLE = planAtShop(
  "https://www.mediaexpert.pl/products/files/27/2770267/instrukcje-obslugi-HAIER-HWS49GA.pdf",
);

/** `n` levels of one row of `bottles`. */
const single = (n: number, bottles: number): number[][] =>
  Array.from({ length: n }, () => [bottles]);

export const FRIDGE_MODELS: readonly FridgeModel[] = [
  // ---- Caso
  {
    id: "caso-winedeluxe-wd-17",
    brand: "Caso",
    model: "WineDeluxe WD 17",
    alsoKnownAs: ["7712"],
    bottles: 17,
    shelves: 2,
    zones: [{ levels: [[6], [5, 6]] }],
    sources: [
      product(`${CASO}en/p/caso-winedeluxewd17/`),
      plan(
        `${CASO}media/managed/27/a9/27a9730368ba2636f347444ee28bd13c/operation-manual-7712-21-02-2025.pdf`,
      ),
    ],
    checkedOn: READ,
    check: ["shelves"], // the manual lists and draws two, the product page says three
  },
  {
    id: "caso-winesafe-18-eb",
    brand: "Caso",
    model: "WineSafe 18 EB",
    alsoKnownAs: ["627", "628", "629"],
    bottles: 18,
    shelves: 3,
    zones: [{ levels: single(3, 6) }],
    sources: [
      product(
        `${CASO}en/p/winesafe-18-eb-inox-compressor-technology-18-bottles-built-in-stainless-steel-frame/`,
      ),
      plan(
        `${CASO}media/managed/32/2f/322fd29ad9b8c09f638ba9491f033bf4/operation-manual-627-628-629-21-11-2024_Zj9CaIu.pdf`,
      ),
    ],
    checkedOn: READ,
  },
  {
    id: "caso-winedeluxe-wd-24",
    brand: "Caso",
    model: "WineDeluxe WD 24",
    alsoKnownAs: ["7713"],
    bottles: 24,
    shelves: 4,
    zones: [{ levels: single(2, 6) }, { levels: single(2, 6) }],
    sources: [
      product(`${CASO}en/p/caso-winedeluxe-wd24/`),
      plan(
        `${CASO}media/managed/8f/99/8f9982a33f29add917070b90c13c76f9/operation-manual-7713-05-06-2025.pdf`,
      ),
    ],
    checkedOn: READ,
  },
  {
    id: "caso-winechef-pro-40",
    brand: "Caso",
    model: "WineChef Pro 40",
    alsoKnownAs: ["772"],
    bottles: 40,
    shelves: 5,
    zones: [{ levels: single(2, 8) }, { levels: single(3, 8) }],
    sources: [
      product(
        `${CASO}en/p/winechef-pro-40-app-controlled-wine-control-device-two-separate-temperature-zones/`,
      ),
      plan(
        `${CASO}media/managed/8d/e2/8de2b2f1fd88af1ff9e646e1ef3f5c63/operation-manual-772-11-08-2025.pdf.pdf`,
      ),
    ],
    checkedOn: READ,
  },
  {
    id: "caso-winedeluxe-wd-41",
    brand: "Caso",
    model: "WineDeluxe WD 41",
    alsoKnownAs: ["7714"],
    bottles: 41,
    shelves: 6,
    zones: [{ levels: single(3, 6) }, { levels: [[6], [6], [5, 6]] }],
    sources: [
      product(`${CASO}en/p/caso-winedeluxe-wd41/`),
      plan(
        `${CASO}media/managed/fc/47/fc47fb72a18c05072977594c100b2809/operation-manual-7714-21-02-2025.pdf`,
      ),
    ],
    checkedOn: READ,
  },

  // ---- Climadiff
  {
    id: "climadiff-cuvee18",
    brand: "Climadiff",
    model: "CUVEE18",
    bottles: 18,
    shelves: 5,
    zones: [{ levels: single(6, 3) }],
    sources: [
      product(
        `${CLIMADIFF}1551-service-wine-cooler-cuvee18-18-bottles-ultra-quiet-3595320108217.html`,
      ),
      climadiffPlan(2736),
    ],
    checkedOn: READ,
  },
  {
    id: "climadiff-cepage33dz",
    brand: "Climadiff",
    model: "CEPAGE33DZ",
    bottles: 33,
    shelves: 4,
    zones: [
      { bottles: 15, levels: single(3, 5) },
      { bottles: 18, levels: [[4, 5], [5], [2, 2]] },
    ],
    sources: [
      product(`${CLIMADIFF}1553-cepage33dz-wine-cellar-33-bottles-dual-zone-3541362410153.html`),
      climadiffPlan(3033),
    ],
    checkedOn: READ,
  },
  {
    id: "climadiff-cepage52f",
    brand: "Climadiff",
    model: "CEPAGE52F",
    bottles: 52,
    shelves: 4,
    zones: [{ levels: [[7], [7], [7, 7], [7, 7], [5, 5]] }],
    sources: [
      product(`${CLIMADIFF}1549-cepage52f-wine-cellar-52-bottles-single-zone-3595320108163.html`),
      climadiffPlan(3042),
    ],
    checkedOn: READ,
  },
  {
    id: "climadiff-cepage52dzf",
    brand: "Climadiff",
    model: "CEPAGE52DZF",
    bottles: 52,
    shelves: 4,
    zones: [
      { bottles: 21, levels: single(3, 7) },
      { bottles: 31, levels: [[7, 7], [7], [5, 5]] },
    ],
    sources: [
      product(`${CLIMADIFF}1548-service-wine-cellar-cepage52dzf-52-bottles-3595320108170.html`),
      climadiffPlan(3046),
    ],
    checkedOn: READ,
  },
  {
    id: "climadiff-cepage108",
    brand: "Climadiff",
    model: "CEPAGE108",
    bottles: 108,
    shelves: 5,
    zones: [{ levels: [[7, 7, 7, 7], [7, 7, 7], [7, 7, 7, 7], [7, 7, 7], [5], [5]] }],
    sources: [
      product(`${CLIMADIFF}1554-cepage108-wine-cellar-108-bottles-single-zone-3595320108187.html`),
      climadiffPlan(3050),
    ],
    checkedOn: READ,
  },

  // ---- EuroCave: the one-temperature cabinets, as they are sold with sliding shelves
  {
    id: "eurocave-v-059v3",
    brand: "EuroCave",
    model: "Compact V-059V3",
    bottles: 38,
    shelves: 4,
    zones: [{ levels: [...single(4, 8), [6]] }],
    sources: [
      product(`${EUROCAVE}2026/06/ec-v059-compact-technical-sheet-pack-premium-062025-en.pdf`),
      EUROCAVE_COMPACT,
    ],
    checkedOn: READ,
  },
  {
    id: "eurocave-v-pure-s",
    brand: "EuroCave",
    model: "Pure V-PURE-S",
    bottles: 74,
    shelves: 5,
    zones: [{ levels: [...single(5, 12), [7, 7]] }],
    sources: [
      product(`${EUROCAVE}2026/06/ec-v-pure-s-premium-technical-sheet-072025.pdf`),
      EUROCAVE_PURE,
    ],
    checkedOn: READ,
  },
  {
    id: "eurocave-v-259v3",
    brand: "EuroCave",
    model: "Compact V-259V3",
    bottles: 110,
    shelves: 13,
    zones: [{ levels: [...single(13, 8), [6]] }],
    sources: [
      product(`${EUROCAVE}2026/06/ec-v259-compact-technical-sheet-premium-pack-062025-en.pdf`),
      EUROCAVE_COMPACT,
    ],
    checkedOn: READ,
  },
  {
    id: "eurocave-v-pure-m",
    brand: "EuroCave",
    model: "Pure V-PURE-M",
    bottles: 141,
    shelves: 10,
    zones: [{ levels: [...single(10, 12), [7, 7, 7]] }],
    sources: [
      product(`${EUROCAVE}2026/06/ec-v-pure-m-premium-technical-sheet-072025.pdf`),
      EUROCAVE_PURE,
    ],
    checkedOn: READ,
  },
  {
    id: "eurocave-v-pure-l",
    brand: "EuroCave",
    model: "Pure V-PURE-L",
    bottles: 182,
    shelves: 14,
    zones: [{ levels: [...single(14, 12), [7, 7]] }],
    sources: [
      product(`${EUROCAVE}2026/06/ec-v-pure-l-premium-technical-sheet-072025.pdf`),
      EUROCAVE_PURE,
    ],
    checkedOn: READ,
  },

  // ---- Haier: its manual is not offered on its own site; both were read as a shop's copy of Haier's own document
  {
    id: "haier-hws42gdau1",
    brand: "Haier",
    model: "HWS42GDAU1",
    bottles: 42,
    shelves: 3,
    zones: [
      { levels: single(2, 7) },
      {
        levels: [
          [7, 7],
          [5, 4, 5],
        ],
      },
    ],
    sources: [product(`${HAIER}fr_FR/products/34004291-hws42gdau1`), HAIER_DUAL],
    checkedOn: READ,
  },
  {
    id: "haier-hws49ga",
    brand: "Haier",
    model: "HWS49GA",
    bottles: 49,
    shelves: 4,
    zones: [{ levels: [...single(3, 7), [7, 7], [5, 4, 5]] }],
    sources: [product(`${HAIER}de_DE/weinklimaschrank/34004216/hws49ga/`), HAIER_SINGLE],
    checkedOn: READ,
  },
  {
    id: "haier-hws77gdau1",
    brand: "Haier",
    model: "HWS77GDAU1",
    bottles: 77,
    shelves: 6,
    zones: [{ levels: [[7], [7, 7], [7]] }, { levels: [[7, 7], [7, 7], [7], [5, 4, 5]] }],
    sources: [product(`${HAIER}en_GB/products/34004785-hws77gdau1-uk`), HAIER_DUAL],
    checkedOn: READ,
    check: ["shelves"], // the manual lists and draws six, the product page says 4 + 1
  },
  {
    id: "haier-hws84ga",
    brand: "Haier",
    model: "HWS84GA",
    bottles: 84,
    shelves: 6,
    zones: [{ levels: [[7], [7, 7], [7, 7], [7, 7], [7, 7], [7], [5, 4, 5]] }],
    sources: [product(`${HAIER}fr_FR/caves-a-vin/34004215/hws84ga/`), HAIER_SINGLE],
    checkedOn: READ,
  },

  // ---- La Sommelière
  {
    id: "la-sommeliere-smart32dz",
    brand: "La Sommelière",
    model: "SMART32DZ",
    bottles: 32,
    shelves: 4,
    zones: [
      {
        bottles: 18,
        levels: [
          [3, 4],
          [4, 3, 4],
        ],
      },
      {
        bottles: 14,
        levels: [
          [4, 4],
          [3, 3],
        ],
      },
    ],
    sources: [
      product(
        `${SOMMELIERE}1360-connected-dual-zone-wine-cooler-smart32dz-32-bottles-3541362506290.html`,
      ),
      sommelierePlan(4574),
    ],
    checkedOn: READ,
  },
  {
    id: "la-sommeliere-smart52",
    brand: "La Sommelière",
    model: "SMART52",
    bottles: 52,
    shelves: 4,
    zones: [
      {
        levels: [
          [7, 7],
          [7, 7],
          [7, 7],
          [5, 5],
        ],
      },
    ],
    sources: [
      product(
        `${SOMMELIERE}1363-smart52-connected-wine-serving-cabinet-52-bottles-3541362506283.html`,
      ),
      sommelierePlan(4387),
    ],
    checkedOn: READ,
  },
  {
    id: "la-sommeliere-smart52dz",
    brand: "La Sommelière",
    model: "SMART52DZ",
    bottles: 52,
    shelves: 4,
    zones: [
      {
        bottles: 28,
        levels: [
          [7, 7],
          [7, 7],
        ],
      },
      {
        bottles: 24,
        levels: [
          [7, 7],
          [5, 5],
        ],
      },
    ],
    sources: [
      product(
        `${SOMMELIERE}1362-connected-dual-zone-wine-cooler-smart52dz-52-bottles-3541362506276.html`,
      ),
      sommelierePlan(4709),
    ],
    checkedOn: READ,
  },
  {
    id: "la-sommeliere-ecs81-2z",
    brand: "La Sommelière",
    model: "ECS81.2Z",
    bottles: 77,
    shelves: 7,
    zones: [
      { bottles: 35, levels: [[7], [7, 7], [7, 7]] },
      { bottles: 42, levels: [...single(4, 7), [5, 4, 5]] },
    ],
    sources: [
      product(
        `${SOMMELIERE}939-double-compartment-wine-cooler-ecs812z-77-bottles-3541362304032.html`,
      ),
      sommelierePlan(5313),
    ],
    checkedOn: READ,
  },
  {
    id: "la-sommeliere-ls102dzblack",
    brand: "La Sommelière",
    model: "LS102DZBLACK",
    bottles: 102,
    shelves: 5,
    zones: [
      {
        bottles: 56,
        levels: [
          [8, 8, 8],
          [8, 8],
          [8, 8],
        ],
      },
      {
        bottles: 46,
        levels: [
          [8, 8],
          [8, 8],
          [5, 4, 5],
        ],
      },
    ],
    sources: [
      product(`${SOMMELIERE}956-dual-zone-wine-cooler-ls102dzblack-102-bottles-3541362310286.html`),
      sommelierePlan(1874),
    ],
    checkedOn: READ,
  },
  {
    id: "la-sommeliere-smart112",
    brand: "La Sommelière",
    model: "SMART112",
    bottles: 112,
    shelves: 5,
    zones: [
      {
        levels: [
          [7, 7],
          [7, 7, 7],
          [7, 7, 7],
          [7, 7, 7],
          [7, 7, 7],
          [5, 4, 5],
        ],
      },
    ],
    sources: [
      product(`${SOMMELIERE}1358-connected-wine-cooler-smart112-112-bottles-3541362507068.html`),
      sommelierePlan(4792),
    ],
    checkedOn: READ,
  },

  // ---- Liebherr
  {
    id: "liebherr-wkees-553",
    brand: "Liebherr",
    model: "WKEes 553",
    bottles: 18,
    shelves: 3,
    zones: [{ levels: single(3, 6) }],
    sources: [
      product(`${LIEBHERR}nl-nl/p/wkees-553-3093418`),
      planAtShop("https://cdn.shopify.com/s/files/1/1288/3869/files/OI_WKEes553_USER_MANUAL.pdf"),
    ],
    checkedOn: READ,
  },
  {
    id: "liebherr-ewtgb-1683",
    brand: "Liebherr",
    model: "EWTgb 1683",
    alsoKnownAs: ["EWTgw 1683"],
    bottles: 33,
    shelves: 4,
    zones: [{ levels: single(2, 5) }, { levels: [[5], [4, 5, 4, 5]] }],
    sources: [product(`${LIEBHERR}nl-nl/p/ewtgb-1683-3093426`), LIEBHERR_WINE_2019, LIEBHERR_EWT],
    checkedOn: READ,
  },
  {
    id: "liebherr-wtes-1672",
    brand: "Liebherr",
    model: "WTes 1672",
    bottles: 34,
    shelves: 5,
    zones: [{ levels: [[6], [8]] }, { levels: [[6], [8], [6]] }],
    sources: [
      LIEBHERR_WINE_2019,
      plan(`${LIEBHERR_FILES}assets/api/fe89a5eb-3720-4591-8d6d-258e9d297817/Original`),
    ],
    checkedOn: READ,
  },
  {
    id: "liebherr-uwtgb-1682",
    brand: "Liebherr",
    model: "UWTgb 1682",
    bottles: 34,
    shelves: 5,
    zones: [{ levels: [[6], [8]] }, { levels: [[6], [8], [6]] }],
    sources: [
      LIEBHERR_WINE_2019,
      plan(`${LIEBHERR_FILES}assets/api/c531f7f3-2d68-4e38-8599-49825ce9d656/Original`),
    ],
    checkedOn: READ,
  },
  {
    id: "liebherr-ewtgb-2383",
    brand: "Liebherr",
    model: "EWTgb 2383",
    alsoKnownAs: ["EWTgw 2383"],
    bottles: 51,
    shelves: 6,
    zones: [{ levels: [[5], [5], [4, 5]] }, { levels: [[5], [4, 5], [4, 5, 4, 5]] }],
    sources: [product(`${LIEBHERR}nl-be/p/ewtgb-2383-3091269`), LIEBHERR_WINE_2019, LIEBHERR_EWT],
    checkedOn: READ,
  },
];

const BY_ID = new Map(FRIDGE_MODELS.map((m) => [m.id, m]));
export const fridgeModel = (id: string): FridgeModel | null => BY_ID.get(id) ?? null;

/** What a person calls it: "Haier HWS49GA". */
export const fridgeName = (m: Pick<FridgeModel, "brand" | "model">): string =>
  `${m.brand} ${m.model}`;

export interface FridgeLayout {
  template: Extract<StorageTemplateId, "cooler_single" | "cooler_dual">;
  /** As a place is made: one bottle a spot. */
  rows: number;
  cols: number;
  zones: StorageZone[];
  /** The bottles in each row, top to bottom: `rows` of them, none wider than `cols`. */
  rowBottles: number[];
  /** The spots of the grid the fridge does not have: rows × cols less its bottles. */
  spareSpots: number;
}

/**
 * The place a model makes. A zone's purpose is the template's own start (as any new wine cooler's), and its
 * temperature is not said: what a fridge is set to is its owner's to fill in.
 */
export function fridgeLayout(m: FridgeModel): FridgeLayout {
  const template = m.zones.length === 1 ? "cooler_single" : "cooler_dual";
  const presets = STORAGE_TEMPLATES[template].zones?.defaults ?? [];
  const zones: StorageZone[] = [];
  const rowBottles: number[] = [];
  m.zones.forEach((zone, i) => {
    const fromRow = rowBottles.length + 1;
    rowBottles.push(...zone.levels.flat());
    zones.push({
      fromRow,
      toRow: rowBottles.length,
      purpose: presets[i]?.purpose ?? "storage",
      targetTempC: null,
    });
  });
  const cols = Math.max(...rowBottles);
  const rows = rowBottles.length;
  return { template, rows, cols, zones, rowBottles, spareSpots: rows * cols - m.bottles };
}

/** The same as a structure, for the checks and for a place's design. */
export const fridgeStructure = (m: FridgeModel): StorageStructure => {
  const { template, rows, cols, zones } = fridgeLayout(m);
  return { template, rows, cols, cellCapacity: 1, zones };
};

/** Letters and digits only: "WTes 1672", "wtes-1672" and "WTES1672" are the same, and so are "è" and "e". */
const plain = (s: string): string => normalizeText(s).replaceAll(" ", "");

/**
 * The models that fit what was typed: brand, model number or both, in any order and however it is spaced or dotted.
 * Nothing typed: all of them. In the list's own order (by brand, small to large), so the results do not jump about.
 */
export function searchFridgeModels(
  query: string,
  brand: FridgeBrand | null = null,
): readonly FridgeModel[] {
  const words = query.split(/\s+/).map(plain).filter(Boolean);
  const whole = words.join("");
  return FRIDGE_MODELS.filter((m) => {
    if (brand && m.brand !== brand) return false;
    if (!whole) return true;
    const names = [m.model, ...(m.alsoKnownAs ?? [])].map((name) => plain(m.brand + name));
    return names.some((name) => name.includes(whole) || words.every((word) => name.includes(word)));
  });
}
