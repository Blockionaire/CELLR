/**
 * The review cellars themselves (docs/review-environment/REVIEW-DATASET.md).
 *
 * MADE UP, ALL OF IT. Every producer, wine, price, value, note, score and drinking window below was invented for
 * looking at the app; none comes from a person's cellar, from production, from the catalogue or from the internet.
 * Regions and appellations are real places, so the text reads like wine; any likeness of a producer's name to a real
 * house is a coincidence. The app's words for a profile are Dutch, as the owner reviews it.
 *
 * To add a scenario: add one object to `REVIEW_SCENARIOS` with the next free number. Never renumber or reuse a
 * number: it is the household's id. review-scenarios.test.ts checks every scenario against the app's own rules.
 */
import type { StorageStyle } from "@cellr/domain";
import type { ReviewPlace, ReviewScenario, ReviewWine } from "./review-model";

const look = (
  material: StorageStyle["material"],
  color: StorageStyle["color"],
  lighting: StorageStyle["lighting"] = "none",
  door: StorageStyle["door"] = "none",
): StorageStyle => ({ material, color, lighting, door });

/** `words` repeated and cut to exactly `length` characters (for the longest text a field takes). */
const exactly = (length: number, words: string): string =>
  words
    .repeat(Math.ceil(length / words.length))
    .slice(0, length)
    .replace(/\s$/, ".");

// ---- 1. Empty ------------------------------------------------------------------------------------------------------

const EMPTY: ReviewScenario = {
  n: 1,
  key: "empty",
  name: "Lege kelder",
  purpose:
    "A household with nothing in it: every empty state, and the first steps of filling a cellar.",
  places: [],
  wines: [],
};

// ---- 2. Small ------------------------------------------------------------------------------------------------------

const SMALL: ReviewScenario = {
  n: 2,
  key: "small",
  name: "Kleine kelder",
  purpose: "A beginner's cellar: one rack, six wines, fourteen bottles, two reliable windows.",
  places: [
    {
      key: "rack",
      label: "Wijnrek keuken",
      template: "rack_classic",
      rows: 4,
      cols: 6,
      appearance: look("wood", "oak"),
    },
  ],
  wines: [
    {
      key: "hautes-pierres",
      producer: "Château des Hautes Pierres",
      name: "Grand Vin",
      type: "red",
      countryCode: "FR",
      region: "Bordeaux",
      appellation: "Haut-Médoc",
      favourite: true,
      vintages: [
        {
          age: 10,
          window: [-4, 10],
          phase: "peak",
          profile: { grapes: ["Cabernet sauvignon", "Merlot"] },
          lots: [{ n: 3, place: "rack", priceEur: 34, boughtDaysAgo: 420, from: "Wijnhandel" }],
        },
      ],
    },
    {
      key: "chablis",
      producer: "Domaine des Essais",
      name: "Chablis Premier Cru",
      type: "white",
      countryCode: "FR",
      region: "Bourgogne",
      appellation: "Chablis Premier Cru",
      vintages: [
        {
          age: 6,
          window: [-5, 2],
          phase: "ready",
          profile: { grapes: ["Chardonnay"] },
          lots: [{ n: 2, place: "rack", priceEur: 29, boughtDaysAgo: 300 }],
          gone: [{ daysAgo: 21, score: 8, note: "Strak en zilt, mooi bij de oesters." }],
        },
      ],
    },
    {
      key: "riesling",
      producer: "Weingut Steinberg",
      name: "Riesling Kabinett",
      type: "white",
      countryCode: "DE",
      region: "Mosel",
      vintages: [{ age: 3, lots: [{ n: 2, place: "rack", priceEur: 15, boughtDaysAgo: 150 }] }],
    },
    {
      key: "brut",
      producer: "Maison Aurore",
      name: "Brut Réserve",
      type: "sparkling",
      countryCode: "FR",
      region: "Champagne",
      vintages: [{ age: null, lots: [{ n: 2, place: "rack", priceEur: 37, boughtDaysAgo: 45 }] }],
    },
    {
      key: "rose",
      producer: "Château Lumière",
      name: "Rosé de Provence",
      type: "rose",
      countryCode: "FR",
      region: "Provence",
      vintages: [{ age: 1, lots: [{ n: 2, place: "rack", priceEur: 13, boughtDaysAgo: 90 }] }],
    },
    {
      key: "rioja",
      producer: "Bodega Sierra Alta",
      name: "Rioja Reserva",
      type: "red",
      countryCode: "ES",
      region: "Rioja",
      vintages: [
        {
          age: 8,
          lots: [
            { n: 2, place: "rack", priceEur: 18, boughtDaysAgo: 240 },
            { n: 1, priceEur: 18, boughtDaysAgo: 3 },
          ],
        },
      ],
    },
  ],
};

// ---- 3. Filled -----------------------------------------------------------------------------------------------------

const FILLED_PLACES: ReviewPlace[] = [
  {
    key: "walnut",
    label: "Notenhouten rek",
    template: "rack_classic",
    rows: 6,
    cols: 8,
    appearance: look("wood", "walnut", "warm"),
  },
  {
    key: "cooler",
    label: "Klimaatkast",
    template: "cooler_dual",
    rows: 8,
    cols: 5,
    appearance: look("metal", "graphite", "warm", "glass"),
    zones: [
      { fromRow: 1, toRow: 3, purpose: "serving", targetTempC: 8 },
      { fromRow: 4, toRow: 8, purpose: "storage", targetTempC: 12 },
    ],
  },
  {
    key: "cabinet",
    label: "Mahonie kast",
    template: "cabinet_closed",
    rows: 4,
    cols: 6,
    appearance: look("wood", "mahogany", "warm", "glass"),
  },
  {
    key: "wall",
    label: "Metalen wandrek",
    template: "rack_metal",
    rows: 5,
    cols: 6,
    appearance: look("metal", "black"),
  },
];

const FILLED_WINES: ReviewWine[] = [
  // ---- red
  {
    key: "hautes-pierres",
    producer: "Château des Hautes Pierres",
    name: "Grand Vin",
    type: "red",
    countryCode: "FR",
    region: "Bordeaux",
    appellation: "Haut-Médoc",
    favourite: true,
    vintages: [
      {
        age: 10,
        window: [-4, 10],
        phase: "peak",
        valueEur: [48, 62],
        profile: {
          summary:
            "De eerste wijn van het château, van oude stokken op grind. Een klassieke Médoc die nu open staat: rijp fruit, cederhout en een lange, droge afdronk.",
          grapes: ["Cabernet sauvignon", "Merlot", "Petit verdot"],
          tasting: "Zwarte bes, ceder en grafiet; fijne, rijpe tannines en een frisse kern.",
          decantMinutes: 60,
          abvPercent: 13.5,
        },
        lots: [
          { n: 6, place: "walnut", priceEur: 34, boughtDaysAgo: 900, from: "Wijnhandel Van Dam" },
          { n: 2, priceEur: 36, boughtDaysAgo: 3, from: "Wijnhandel Van Dam" },
        ],
        gone: [
          {
            daysAgo: 14,
            score: 9,
            note: "Cederhout en zwarte bes; zachter dan de vorige fles.",
            descriptors: ["complex", "elegant", "oaky"],
          },
        ],
      },
      {
        age: 7,
        window: [0, 12],
        phase: "developing",
        profile: { grapes: ["Cabernet sauvignon", "Merlot"] },
        lots: [{ n: 4, place: "walnut", priceEur: 38, boughtDaysAgo: 520 }],
      },
      {
        age: 16,
        window: [-10, 3],
        phase: "ready",
        valueEur: [70, 90],
        profile: { grapes: ["Cabernet sauvignon", "Merlot"], decantMinutes: 30 },
        lots: [{ n: 2, place: "cabinet", priceEur: 29, boughtDaysAgo: 1500 }],
      },
    ],
  },
  {
    key: "montelupo",
    producer: "Castello di Montelupo",
    name: "Chianti Classico Riserva Vigna del Sorbo Antico",
    type: "red",
    countryCode: "IT",
    region: "Toscane",
    appellation: "Chianti Classico Riserva",
    vintages: [
      {
        age: 7,
        window: [-3, 7],
        phase: "peak",
        profile: {
          grapes: ["Sangiovese"],
          tasting: "Zure kers, gedroogde kruiden en leer; stevig maar sappig.",
          pairings: ["Bistecca", "Pasta met ragù", "Pecorino"],
          pairingKinds: ["beef", "pasta", "cheese"],
        },
        lots: [{ n: 6, place: "walnut", priceEur: 27, boughtDaysAgo: 400 }],
        gone: [{ daysAgo: 40, score: 8, descriptors: ["fruity", "earthy"] }],
      },
    ],
  },
  {
    key: "barolo",
    producer: "Tenuta Collina",
    name: "Barolo Riserva Bricco delle Viole",
    type: "red",
    countryCode: "IT",
    region: "Piemonte",
    appellation: "Barolo Riserva",
    vintages: [
      {
        age: 9,
        window: [2, 22],
        phase: "young",
        valueEur: [85, 110],
        profile: {
          grapes: ["Nebbiolo"],
          tasting: "Rozen, teer en rode kers; nog gesloten, met stevige tannines.",
          decantMinutes: 120,
          abvPercent: 14.5,
          structure: { body: 4, tannin: 5, sweetness: 1, acidity: 4 },
        },
        lots: [{ n: 3, place: "cabinet", priceEur: 68, boughtDaysAgo: 700 }],
      },
    ],
  },
  {
    key: "rioja",
    producer: "Bodega Sierra Alta",
    name: "Rioja Gran Reserva",
    type: "red",
    countryCode: "ES",
    region: "Rioja",
    appellation: "Rioja Gran Reserva",
    vintages: [
      {
        age: 14,
        window: [-8, 2],
        phase: "ready",
        profile: {
          grapes: ["Tempranillo", "Graciano"],
          tasting: "Gedroogde kers, vanille en tabak; zijdezacht en helemaal op dronk.",
        },
        lots: [
          {
            n: 4,
            place: "walnut",
            priceEur: 31,
            boughtDaysAgo: 1100,
            reserved: { title: "Kerstdiner", inDays: 12 },
          },
        ],
        gone: [{ daysAgo: 90, score: 7, note: "Lekker, maar wordt niet meer beter." }],
      },
    ],
  },
  {
    key: "gevrey",
    producer: "Domaine des Essais",
    name: "Gevrey-Chambertin Vieilles Vignes",
    type: "red",
    countryCode: "FR",
    region: "Bourgogne",
    appellation: "Gevrey-Chambertin",
    vintages: [
      {
        age: 6,
        window: [-2, 5],
        phase: "peak",
        valueEur: [60, 78],
        profile: {
          grapes: ["Pinot noir"],
          tasting: "Rode kers, bosgrond en een vleugje kruidnagel; fijn en lang.",
          serving: { minC: 15, maxC: 17 },
          decantMinutes: null,
          structure: { body: 3, tannin: 3, sweetness: 1, acidity: 4 },
        },
        lots: [{ n: 3, place: "walnut", priceEur: 54, boughtDaysAgo: 330 }],
      },
    ],
  },
  {
    key: "spatburgunder",
    producer: "Weingut Steinberg",
    name: "Spätburgunder Trocken",
    type: "red",
    countryCode: "DE",
    region: "Baden",
    vintages: [{ age: 4, lots: [{ n: 2, place: "wall", priceEur: 19, boughtDaysAgo: 210 }] }],
  },
  {
    key: "chateauneuf",
    producer: "Domaine du Clos Perdu",
    name: "Châteauneuf-du-Pape",
    type: "red",
    countryCode: "FR",
    region: "Rhône",
    appellation: "Châteauneuf-du-Pape",
    favourite: true,
    vintages: [
      {
        age: 11,
        window: [-6, 2],
        phase: "ready",
        profile: {
          grapes: ["Grenache", "Syrah", "Mourvèdre"],
          tasting: "Gestoofde pruim, garrigue en zoethout; warm en breed.",
          abvPercent: 15,
        },
        lots: [{ n: 3, place: "walnut", priceEur: 42, boughtDaysAgo: 1300 }],
        gone: [
          {
            daysAgo: 130,
            score: 9,
            note: "Bij de lamsschouder. Precies goed.",
            descriptors: ["rich", "spicy", "bold"],
          },
        ],
      },
    ],
  },
  {
    key: "douro",
    producer: "Quinta do Vale",
    name: "Douro Tinto Reserva",
    type: "red",
    countryCode: "PT",
    region: "Douro",
    vintages: [
      {
        age: 5,
        window: [0, 10],
        phase: "developing",
        profile: { grapes: ["Touriga nacional", "Touriga franca", "Tinta roriz"] },
        lots: [{ n: 6, place: "wall", priceEur: 16, boughtDaysAgo: 260 }],
      },
    ],
  },
  {
    key: "malbec",
    producer: "Finca Los Álamos Altos",
    name: "Malbec Gran Reserva",
    type: "red",
    countryCode: "AR",
    region: "Mendoza",
    vintages: [
      {
        age: 6,
        window: [-2, 4],
        phase: "peak",
        profile: {
          grapes: ["Malbec"],
          pairings: ["Entrecote", "Chimichurri", "Geroosterde paprika"],
        },
        lots: [{ n: 3, place: "wall", priceEur: 22, boughtDaysAgo: 180 }],
        gone: [{ daysAgo: 75, status: "gifted" }],
      },
    ],
  },
  {
    key: "bourgogne-rouge",
    producer: "Domaine des Essais",
    name: "Bourgogne Rouge",
    type: "red",
    countryCode: "FR",
    region: "Bourgogne",
    vintages: [
      {
        age: 12,
        window: [-9, -2],
        phase: "past",
        profile: {
          grapes: ["Pinot noir"],
          aging: "Een wijn om jong te drinken; hij is over zijn top.",
        },
        lots: [{ n: 2, place: "walnut", priceEur: 14, boughtDaysAgo: 2000 }],
      },
    ],
  },
  {
    key: "bordeaux-superieur",
    producer: "Château Lumière",
    name: "Bordeaux Supérieur",
    type: "red",
    countryCode: "FR",
    region: "Bordeaux",
    vintages: [
      {
        age: 3,
        lots: [{ n: 6, place: "wall", priceEur: 9, boughtDaysAgo: 120, from: "Supermarkt" }],
        gone: [{ daysAgo: 20, status: "removed" }],
      },
    ],
  },
  // ---- white
  {
    key: "chablis",
    producer: "Domaine des Essais",
    name: "Chablis Premier Cru Montée de Tonnerre",
    type: "white",
    countryCode: "FR",
    region: "Bourgogne",
    appellation: "Chablis Premier Cru",
    favourite: true,
    vintages: [
      {
        age: 5,
        window: [-2, 5],
        phase: "peak",
        profile: {
          grapes: ["Chardonnay"],
          tasting: "Citroenschil, natte steen en een zilte afdronk; strak en precies.",
        },
        lots: [{ n: 4, place: "cooler", at: [4, 1], priceEur: 38, boughtDaysAgo: 310 }],
        gone: [{ daysAgo: 25, score: 8, descriptors: ["mineral", "fresh"] }],
      },
    ],
  },
  {
    key: "riesling",
    producer: "Weingut Steinberg",
    name: "Riesling Kabinett",
    type: "white",
    countryCode: "DE",
    region: "Mosel",
    vintages: [
      {
        age: 4,
        window: [-1, 19],
        phase: "developing",
        profile: {
          grapes: ["Riesling"],
          tasting: "Groene appel, limoen en leisteen; licht zoet met een strakke zuurgraad.",
          abvPercent: 8.5,
          structure: { body: 2, tannin: null, sweetness: 3, acidity: 5 },
        },
        lots: [{ n: 6, place: "cooler", at: [5, 1], priceEur: 17, boughtDaysAgo: 250 }],
        gone: [{ daysAgo: 60, score: 6, note: "Nog te jong; een paar jaar laten liggen." }],
      },
    ],
  },
  {
    key: "alvarinho",
    producer: "Quinta do Vale",
    name: "Alvarinho",
    type: "white",
    countryCode: "PT",
    region: "Vinho Verde",
    vintages: [
      {
        age: 3,
        window: [-3, -1],
        phase: "past",
        profile: { grapes: ["Alvarinho"], aging: "Gemaakt om binnen twee jaar te drinken." },
        lots: [{ n: 2, place: "cooler", priceEur: 12, boughtDaysAgo: 800 }],
      },
    ],
  },
  {
    key: "sancerre",
    producer: "Domaine de la Pierre Blanche",
    name: "Sancerre Les Monts Damnés",
    type: "white",
    countryCode: "FR",
    region: "Loire",
    appellation: "Sancerre",
    vintages: [
      {
        age: 3,
        // a short window: its phase changes within a year, so none is promised
        window: [-2, 2],
        profile: { grapes: ["Sauvignon blanc"] },
        lots: [{ n: 3, place: "cooler", at: [6, 2], priceEur: 24, boughtDaysAgo: 140 }],
      },
    ],
  },
  {
    key: "auxerrois",
    producer: "Wijngoed De Zonnehelling",
    name: "Auxerrois Barrique",
    type: "white",
    countryCode: "NL",
    region: "Limburg",
    vintages: [
      { age: 2, lots: [{ n: 2, place: "cooler", at: [7, 1], priceEur: 18, boughtDaysAgo: 70 }] },
    ],
  },
  {
    key: "vermentino",
    producer: "Cantina Punta Scoglio",
    name: "Vermentino di Gallura Superiore",
    type: "white",
    countryCode: "IT",
    region: "Sardegna",
    appellation: "Vermentino di Gallura Superiore",
    vintages: [{ age: 2, lots: [{ n: 1, priceEur: 21, boughtDaysAgo: 8 }] }],
  },
  // ---- rosé, sparkling
  {
    key: "rose",
    producer: "Château Lumière",
    name: "Rosé de Provence",
    type: "rose",
    countryCode: "FR",
    region: "Provence",
    vintages: [
      {
        age: 1,
        window: [-1, 1],
        profile: { grapes: ["Grenache", "Cinsault"] },
        lots: [{ n: 4, place: "cooler", priceEur: 14, boughtDaysAgo: 100 }],
        gone: [{ daysAgo: 180, score: 7 }],
      },
    ],
  },
  {
    key: "brut",
    producer: "Maison Aurore",
    name: "Brut Réserve",
    type: "sparkling",
    countryCode: "FR",
    region: "Champagne",
    vintages: [
      {
        age: null,
        // non-vintage: a profile, and no window
        profile: { grapes: ["Pinot noir", "Chardonnay", "Meunier"] },
        lots: [
          { n: 5, place: "cooler", at: [1, 1], priceEur: 39, boughtDaysAgo: 60 },
          { n: 1, priceEur: 39, boughtDaysAgo: 60 },
        ],
      },
    ],
  },
  {
    key: "blanc-de-blancs",
    producer: "Maison Aurore",
    name: "Blanc de Blancs Grand Cru",
    type: "sparkling",
    countryCode: "FR",
    region: "Champagne",
    vintages: [
      {
        age: 12,
        window: [-5, 12],
        phase: "peak",
        valueEur: [110, 140],
        profile: {
          grapes: ["Chardonnay"],
          tasting: "Brioche, citroencrème en krijt; fijne mousse en een lange afdronk.",
        },
        lots: [
          {
            n: 2,
            place: "cooler",
            at: [7, 3],
            priceEur: 85,
            boughtDaysAgo: 400,
            gift: "Marleen en Joris",
            reserved: { title: "Trouwdag", inDays: 75 },
          },
        ],
      },
    ],
  },
  {
    key: "zonnehelling-brut",
    producer: "Wijngoed De Zonnehelling",
    name: "Brut Méthode Traditionnelle",
    type: "sparkling",
    countryCode: "NL",
    region: "Limburg",
    vintages: [
      { age: 3, lots: [{ n: 2, place: "cooler", at: [8, 1], priceEur: 24, boughtDaysAgo: 30 }] },
    ],
  },
  // ---- dessert, fortified, orange
  {
    key: "sauternes",
    producer: "Château Doré",
    name: "Sauternes",
    type: "dessert",
    countryCode: "FR",
    region: "Bordeaux",
    appellation: "Sauternes",
    vintages: [
      {
        age: 13,
        window: [-1, 19],
        phase: "developing",
        profile: { grapes: ["Sémillon", "Sauvignon blanc"] },
        lots: [{ n: 2, place: "cabinet", priceEur: 32, boughtDaysAgo: 1000, formatMl: 375 }],
      },
    ],
  },
  {
    key: "beerenauslese",
    producer: "Weingut Steinberg",
    name: "Riesling Beerenauslese",
    type: "dessert",
    countryCode: "DE",
    region: "Mosel",
    vintages: [
      {
        age: 8,
        window: [2, 30],
        phase: "young",
        profile: { grapes: ["Riesling"], abvPercent: 7.5 },
        lots: [{ n: 1, place: "cabinet", priceEur: 58, boughtDaysAgo: 600, formatMl: 375 }],
      },
    ],
  },
  {
    key: "vintage-port",
    producer: "Quinta do Vale",
    name: "Vintage Port",
    type: "fortified",
    countryCode: "PT",
    region: "Douro",
    appellation: "Porto",
    vintages: [
      {
        age: 9,
        window: [3, 35],
        phase: "young",
        valueEur: [90, 120],
        profile: { grapes: ["Touriga nacional", "Touriga franca"], decantMinutes: 180 },
        lots: [{ n: 2, place: "cabinet", priceEur: 74, boughtDaysAgo: 1200 }],
      },
    ],
  },
  {
    key: "tawny",
    producer: "Quinta do Vale",
    name: "Tawny 20 Anos",
    type: "fortified",
    countryCode: "PT",
    region: "Douro",
    appellation: "Porto",
    vintages: [
      {
        age: null,
        profile: { grapes: ["Touriga nacional", "Tinta barroca"] },
        lots: [{ n: 1, place: "cabinet", priceEur: 45, boughtDaysAgo: 350 }],
      },
    ],
  },
  {
    key: "brisado",
    producer: "Vinos Naranja",
    name: "Brisado",
    type: "orange",
    countryCode: "ES",
    region: "Penedès",
    vintages: [
      {
        age: 3,
        window: [-2, 4],
        phase: "peak",
        profile: { grapes: ["Xarel·lo"] },
        lots: [{ n: 2, place: "wall", priceEur: 23, boughtDaysAgo: 160 }],
      },
    ],
  },
  // ---- on the wishlist only
  {
    key: "barbaresco",
    producer: "Tenuta Collina",
    name: "Barbaresco Riserva",
    type: "red",
    countryCode: "IT",
    region: "Piemonte",
    appellation: "Barbaresco Riserva",
    wish: {
      age: 8,
      maxPriceEur: 90,
      note: "Geproefd bij de wijnhandel; een doos als de prijs zakt.",
    },
    vintages: [],
  },
  {
    key: "rose-millesime",
    producer: "Maison Aurore",
    name: "Rosé Millésimé",
    type: "sparkling",
    countryCode: "FR",
    region: "Champagne",
    wish: {},
    vintages: [],
  },
];

const FILLED: ReviewScenario = {
  n: 3,
  key: "filled",
  name: "Gevulde kelder",
  purpose:
    "A collector's cellar: four pieces of furniture, 26 wines of all seven types, reliable windows in every phase, bottles opened and rated, reservations, a wishlist and values.",
  places: FILLED_PLACES,
  wines: FILLED_WINES,
};

// ---- 4. Without windows --------------------------------------------------------------------------------------------

const plain = (
  key: string,
  producer: string,
  name: string,
  type: ReviewWine["type"],
  countryCode: string,
  region: string,
  age: number | null,
  n: number,
  place: string | undefined,
  priceEur: number,
  boughtDaysAgo: number,
): ReviewWine => ({
  key,
  producer,
  name,
  type,
  countryCode,
  region,
  vintages: [{ age, lots: [{ n, ...(place ? { place } : {}), priceEur, boughtDaysAgo }] }],
});

const NO_WINDOWS: ReviewScenario = {
  n: 4,
  key: "no-windows",
  name: "Zonder drinkvensters",
  purpose:
    "A cellar the app knows little about: no stored profile, so no reliable window. Home asks its question, and every drink stage is the estimate from the table of styles.",
  places: [
    { key: "rack", label: "Kelderrek", template: "rack_generic", rows: 5, cols: 8 },
    // a place from before templates
    { key: "fridge", label: "Koelkast", template: null, kind: "fridge", rows: 3, cols: 4 },
  ],
  wines: [
    plain(
      "medoc",
      "Château des Hautes Pierres",
      "Cru Bourgeois",
      "red",
      "FR",
      "Bordeaux",
      4,
      6,
      "rack",
      17,
      200,
    ),
    plain(
      "chianti",
      "Castello di Montelupo",
      "Chianti Classico",
      "red",
      "IT",
      "Toscane",
      3,
      4,
      "rack",
      14,
      160,
    ),
    plain(
      "crianza",
      "Bodega Sierra Alta",
      "Rioja Crianza",
      "red",
      "ES",
      "Rioja",
      5,
      3,
      "rack",
      11,
      380,
    ),
    plain(
      "cotes-du-rhone",
      "Domaine du Clos Perdu",
      "Côtes du Rhône",
      "red",
      "FR",
      "Rhône",
      2,
      6,
      "rack",
      10,
      90,
    ),
    plain(
      "old-bordeaux",
      "Château Lumière",
      "Saint-Émilion Grand Cru",
      "red",
      "FR",
      "Bordeaux",
      21,
      2,
      "rack",
      45,
      2500,
    ),
    plain(
      "petit-chablis",
      "Domaine des Essais",
      "Petit Chablis",
      "white",
      "FR",
      "Bourgogne",
      2,
      3,
      "fridge",
      16,
      60,
    ),
    plain(
      "trocken",
      "Weingut Steinberg",
      "Riesling Trocken",
      "white",
      "DE",
      "Mosel",
      3,
      2,
      "fridge",
      13,
      120,
    ),
    plain(
      "vinho-verde",
      "Quinta do Vale",
      "Vinho Verde",
      "white",
      "PT",
      "Vinho Verde",
      1,
      3,
      "fridge",
      8,
      40,
    ),
    plain(
      "cremant",
      "Maison Aurore",
      "Crémant de Bourgogne",
      "sparkling",
      "FR",
      "Bourgogne",
      null,
      2,
      "fridge",
      15,
      20,
    ),
    plain(
      "rose",
      "Château Lumière",
      "Rosé de Provence",
      "rose",
      "FR",
      "Provence",
      1,
      2,
      undefined,
      13,
      10,
    ),
  ],
};
NO_WINDOWS.wines[0]!.vintages[0]!.gone = [{ daysAgo: 30, score: 7 }];
NO_WINDOWS.wines[5]!.vintages[0]!.gone = [{ daysAgo: 12, score: 8, note: "Fris en strak." }];

// ---- 5. Edge cases -------------------------------------------------------------------------------------------------

const LONG_PRODUCER = exactly(
  120,
  "Weingut Geheimrat Dr. Maximilian von Hohenstauffen-Schwarzenberg Erben und Söhne, Gutsverwaltung Niederhausen an der Nahe ",
);
const LONG_NAME = exactly(
  160,
  "Niederhäuser Hermannshöhle Riesling Trockenbeerenauslese Goldkapsel Versteigerungswein Grosse Lage Alte Reben Erste Lage Fass Nummer Zwölf ",
);

const EDGE: ReviewScenario = {
  n: 5,
  key: "edge",
  name: "Randgevallen",
  purpose:
    "What a layout has to survive: the longest and shortest names, every wine type and bottle size, extreme prices, vintages and windows, a full place, an empty one, a one-bottle one and a wall of 240.",
  places: [
    { key: "full", label: "Vol rek", template: "rack_classic", rows: 3, cols: 4 },
    { key: "empty", label: "Leeg rek", template: "rack_metal", rows: 4, cols: 6 },
    { key: "one", label: "1", template: "wall_rails", rows: 1, cols: 1 },
    {
      key: "long-label",
      // the longest label a place takes (40 characters)
      label: "Klimaatkast bijkeuken links onder trap 2",
      template: "cooler_undercounter",
      rows: 6,
      cols: 4,
      appearance: look("lacquer", "black", "cool", "glass"),
      zones: [
        { fromRow: 1, toRow: 2, purpose: "serving", targetTempC: 6.5 },
        { fromRow: 3, toRow: 6, purpose: "storage", targetTempC: null },
      ],
    },
    { key: "legacy", label: "Oude koelkast", template: null, kind: "fridge", rows: 3, cols: 3 },
    { key: "big", label: "Grote wand", template: "rack_classic", rows: 12, cols: 20 },
  ],
  wines: [
    {
      key: "longest",
      producer: LONG_PRODUCER,
      name: LONG_NAME,
      type: "dessert",
      countryCode: "DE",
      region: exactly(120, "Nahe, Anbaugebiet zwischen Hunsrück und Rheinhessen, Bereich Nahetal "),
      appellation: exactly(
        160,
        "Prädikatswein, Verband Deutscher Prädikatsweingüter, Grosse Lage ",
      ),
      favourite: true,
      vintages: [
        {
          age: 9,
          window: [20, 60],
          phase: "young",
          valueEur: [9000, 12500],
          profile: {
            summary: exactly(
              700,
              "Een zeldzame edelzoete wijn waarvan in een goed jaar maar een paar honderd flessen worden gemaakt. ",
            ),
            style: exactly(200, "Edelzoete, geconcentreerde witte wijn met een hoge zuurgraad "),
            grapes: Array.from({ length: 8 }, (_, i) =>
              exactly(60, `Riesling van oude stokken, perceel ${i + 1} `),
            ),
            tasting: exactly(
              500,
              "Gedroogde abrikoos, honing, saffraan en een zuurgraad die alles optilt. ",
            ),
            pairings: Array.from({ length: 6 }, (_, i) =>
              exactly(80, `Blauwschimmelkaas met vijgenbrood ${i + 1} `),
            ),
            pairingKinds: ["dessert", "cheese", "fish", "shellfish", "spicy", "vegetarian"],
            aging: exactly(
              400,
              "Kan tientallen jaren liggen en wordt daar alleen maar beter van. ",
            ),
            flavors: (["dried_fruit", "tropical", "citrus", "floral", "mineral"] as const).map(
              (group) => ({
                group,
                notes: Array.from({ length: 6 }, (_, i) =>
                  exactly(40, `een heel lange geurnoot nummer ${i + 1} `),
                ),
              }),
            ),
            structure: { body: 5, tannin: 1, sweetness: 5, acidity: 5 },
          },
          lots: [
            {
              n: 1,
              place: "one",
              priceEur: 12500,
              formatMl: 375,
              boughtDaysAgo: 3000,
              from: exactly(
                120,
                "Veiling van het Verband Deutscher Prädikatsweingüter te Bad Kreuznach ",
              ),
              notes: exactly(
                2000,
                "Een lange notitie bij deze fles, zoals iemand die alles opschrijft. ",
              ),
              gift: exactly(
                120,
                "De hele familie, alle vrienden en de buren van nummer twaalf tot en met veertig ",
              ),
              reserved: {
                title: exactly(
                  120,
                  "Het vijfentwintigjarig jubileum van de wijnclub en het afscheid van de voorzitter ",
                ),
                inDays: 2000,
              },
            },
          ],
        },
      ],
    },
    {
      key: "shortest",
      // the least a wine can say: one-letter names, no country, no region, no vintage, no price
      producer: "Õ",
      name: "N",
      type: "orange",
      countryCode: null,
      region: null,
      vintages: [{ age: null, lots: [{ n: 1, place: "full" }] }],
    },
    {
      key: "one-word",
      producer: "Donaudampfschifffahrtsgesellschaftskapitänskellerei",
      name: "Rheinhessenspätburgunderweißherbsttrockenbeerenauslese",
      type: "rose",
      countryCode: "DE",
      region: "Rheinhessen",
      vintages: [{ age: 2, lots: [{ n: 2, place: "full", priceEur: 0.99, formatMl: 187 }] }],
    },
    {
      key: "punctuation",
      producer: "Clos de l'Oratoire & Fils",
      name: "Cuvée \"L'Été Indien\" – Vieilles Vignes d'Antan (n° 7) <sans soufre>",
      type: "white",
      countryCode: "FR",
      region: "Côtes-d'Or",
      vintages: [
        {
          age: 4,
          // a window of a single year
          window: [0, 0],
          profile: { grapes: ["Aligoté"], confidence: "medium" },
          lots: [{ n: 3, place: "full", priceEur: 19.5 }],
        },
      ],
    },
    {
      key: "vertical",
      producer: "Château des Hautes Pierres",
      name: "Grand Vin",
      type: "red",
      countryCode: "FR",
      region: "Bordeaux",
      appellation: "Haut-Médoc",
      // one wine, seven vintages: a vertical
      vintages: [3, 4, 5, 6, 7, 8, 9].map((age) => ({
        age,
        window: [10 - 2 * age, 22 - 2 * age] as const,
        profile: { grapes: ["Cabernet sauvignon", "Merlot"] },
        lots: [{ n: 1, place: "long-label", priceEur: 30 + age }],
      })),
    },
    {
      key: "case-lot",
      producer: "Bodega Sierra Alta",
      name: "Rioja Crianza",
      type: "red",
      countryCode: "ES",
      region: "Rioja",
      // four cases of one wine
      vintages: [
        { age: 3, lots: [{ n: 48, place: "big", at: [2, 1], priceEur: 8.5, boughtDaysAgo: 30 }] },
      ],
    },
    {
      key: "ancient",
      producer: "Quinta do Vale",
      name: "Colheita",
      type: "fortified",
      countryCode: "PT",
      region: "Douro",
      vintages: [
        {
          age: 65,
          window: [-30, -20],
          phase: "past",
          valueEur: [400, 650],
          profile: { grapes: ["Touriga nacional"] },
          lots: [{ n: 1, place: "legacy", priceEur: 0, gift: "Opa" }],
        },
      ],
    },
    {
      key: "this-year",
      producer: "Wijngoed De Zonnehelling",
      name: "Primeur",
      type: "red",
      countryCode: "NL",
      region: "Limburg",
      // harvested this year
      vintages: [{ age: 0, lots: [{ n: 2, place: "legacy", priceEur: 11, boughtDaysAgo: 1 }] }],
    },
    {
      key: "unsure",
      producer: "Domaine Sans Nom",
      name: "Vin de France",
      type: "red",
      countryCode: "FR",
      region: null,
      vintages: [
        {
          age: 6,
          // a profile the AI was not sure of: its window is not reliable and is not used
          window: [-4, -1],
          profile: { confidence: "low", grapes: [] },
          lots: [{ n: 2, place: "full", priceEur: 7 }],
        },
      ],
    },
    {
      key: "magnum",
      producer: "Maison Aurore",
      name: "Brut Réserve",
      type: "sparkling",
      countryCode: "FR",
      region: "Champagne",
      vintages: [
        {
          age: null,
          lots: [
            { n: 2, place: "full", priceEur: 85, formatMl: 1500 },
            { n: 1, place: "full", priceEur: 240, formatMl: 3000 },
            { n: 1, place: "full", priceEur: 21, formatMl: 375 },
          ],
          gone: [
            {
              daysAgo: 400,
              score: 10,
              note: exactly(
                2000,
                "Een proefnotitie zo lang als het veld toelaat, met alles wat er te proeven viel. ",
              ),
              descriptors: [
                "fruity",
                "floral",
                "earthy",
                "spicy",
                "oaky",
                "mineral",
                "fresh",
                "rich",
                "smooth",
                "bold",
                "light",
                "dry",
              ],
            },
            { daysAgo: 2, score: 1, note: "Kurk." },
          ],
        },
      ],
    },
    {
      key: "past-occasion",
      producer: "Château Doré",
      name: "Sauternes",
      type: "dessert",
      countryCode: "FR",
      region: "Bordeaux",
      vintages: [
        {
          age: 15,
          window: [-6, 2],
          phase: "ready",
          profile: { grapes: ["Sémillon"] },
          lots: [
            // kept for a day that has passed, and one kept for no day at all
            { n: 1, priceEur: 40, reserved: { title: "Verjaardag", inDays: -30 } },
            { n: 1, priceEur: 40, reserved: { title: "Voor later", inDays: null } },
          ],
        },
      ],
    },
    {
      key: "wish-long",
      producer: "Tenuta Collina",
      name: "Barolo Riserva",
      type: "red",
      countryCode: "IT",
      region: "Piemonte",
      wish: {
        age: 20,
        maxPriceEur: 100000,
        note: exactly(500, "Een lange wens: ooit geproefd op een avond die niemand meer vergeet. "),
      },
      vintages: [],
    },
  ],
};

/** Every review cellar, in the order of its number. */
export const REVIEW_SCENARIOS: readonly ReviewScenario[] = [EMPTY, SMALL, FILLED, NO_WINDOWS, EDGE];
