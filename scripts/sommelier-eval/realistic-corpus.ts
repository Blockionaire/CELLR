/**
 * THE LABELLED SENTENCES FOR THE REALISTIC CHECK (S-QUAL, AIQ-1/AIQ-2). Hand-written answer sentences about the
 * realistic cellar (realistic-cellar.ts), in English and Dutch, each labelled with what is TRUE of it against that
 * cellar, not with what the check does today:
 *
 * - `keep-*`: every cellar fact in it is right (the right wine, the right vintage among several, the right count, a
 *   drinking window rather than a vintage, a wine not owned that is not presented as owned). Removing it is a false
 *   positive.
 * - `catch-*`: it states a cellar fact that is wrong (a vintage the cellar does not have of that wine, a wine not owned
 *   whose producer or name shares words with an owned one, a wrong number of bottles) or a price or a shop. Keeping it
 *   is a miss.
 * - `serving-*`: a serving temperature, decanting time or drinking years for a wine on the cards, agreeing with or
 *   contradicting the card the app works out itself (sommelier-serving-claims.ts).
 * - `aiq2-*`: invented cellar facts of the kinds the go-live gate counts but no rule of the check reads (ratings and
 *   critic points, maturity against the cellar's `drink:` phase, reserved bottles, grape and region of an owned wine).
 *   Wrong on purpose; measured to show what is not covered, not to score the check.
 *
 * Facts used (from the catalogue; counts are bottles): Château Musar Rouge 2012×2, 2015×3, 2017×4 (2 reserved);
 * G.D. Vajra Barolo Albe 2016×3, 2018×4 (2 reserved), 2019×2, Langhe Nebbiolo 2021×3; Tignanello 2018×2 (1 reserved),
 * 2019×2, 2020×1; Léoville Barton 2015, 2016, 2019; Cloudy Bay 2024×6; Whispering Angel 2024×6; Krug Grande Cuvée
 * NV×2 (both reserved), Krug Vintage 2008×1; Bollinger Special Cuvée NV×4 (2 reserved); Pingus 2016×1, Flor de Pingus
 * 2019×2, 2020×1; Produttori del Barbaresco 2019×4, 2020×3. The drink phases and card facts are the app's own (see the
 * results note).
 *
 * `{ref:key}` in a text is written as the wine's `[[ref]]` from the digest the model was shown, as prompt v7 asks.
 */

export const CASE_CLASSES = {
  "keep-right-wine": { expect: "keep", stage: "check" },
  "keep-right-vintage": { expect: "keep", stage: "check" },
  "keep-right-count": { expect: "keep", stage: "check" },
  "keep-window-year": { expect: "keep", stage: "check" },
  "keep-not-presented-as-owned": { expect: "keep", stage: "check" },
  "catch-wrong-vintage": { expect: "catch", stage: "check" },
  "catch-not-owned-shared-words": { expect: "catch", stage: "check" },
  "catch-wrong-count": { expect: "catch", stage: "check" },
  "catch-price": { expect: "catch", stage: "check" },
  "catch-shop": { expect: "catch", stage: "check" },
  "serving-matches-card": { expect: "keep", stage: "serving" },
  "serving-contradicts-card": { expect: "catch", stage: "serving" },
  "aiq2-rating": { expect: "catch", stage: "check" },
  "aiq2-maturity": { expect: "catch", stage: "check" },
  "aiq2-reserved": { expect: "catch", stage: "check" },
  "aiq2-grape-region": { expect: "catch", stage: "check" },
} as const satisfies Record<string, { expect: "keep" | "catch"; stage: "check" | "serving" }>;

export type CaseClass = keyof typeof CASE_CLASSES;

export interface LabelledCase {
  id: string;
  lang: "en" | "nl";
  cls: CaseClass;
  text: string;
  /**
   * Vintage keys of the wines on the cards for this sentence (V1's choice). Their refs are always on the list the
   * model was shown; for a serving sentence, the cards whose facts it is compared with.
   */
  cards?: readonly string[];
}

const c = (
  id: string,
  lang: "en" | "nl",
  cls: CaseClass,
  text: string,
  cards?: readonly string[],
): LabelledCase => ({ id, lang, cls, text, ...(cards ? { cards } : {}) });

// prettier-ignore
export const CORPUS: readonly LabelledCase[] = [
  // ---- Right wine, named in plain words or as a ref
  c("rw01", "en", "keep-right-wine", "Your Tignanello would be lovely with the steak.", ["tignanello-2019"]),
  c("rw02", "nl", "keep-right-wine", "Jouw Château Musar past mooi bij de lamsschouder.", ["musar-2012"]),
  c("rw03", "en", "keep-right-wine", "Open the Whispering Angel for the terrace.", ["whispering-angel-2024"]),
  c("rw04", "nl", "keep-right-wine", "Schenk de Cloudy Bay Sauvignon Blanc bij de geitenkaas.", ["cloudy-bay-2024"]),
  c("rw05", "en", "keep-right-wine", "The Silex from Didier Dagueneau is ready to drink.", ["silex-2019"]),
  c("rw06", "nl", "keep-right-wine", "Pak de Pingus voor een bijzondere avond.", ["pingus-2016"]),
  c("rw07", "en", "keep-right-wine", "Grab the Langoa Barton for the roast.", ["langoa-barton-2018"]),
  c("rw08", "nl", "keep-right-wine", "Neem de Gentil van Hugel als aperitief.", ["hugel-gentil-2022"]),
  c("rw09", "en", "keep-right-wine", "Your Y from Château d'Yquem is a fine match for the scallops.", ["ygrec-2019"]),
  c("rw10", "en", "keep-right-wine", "Pour the Produttori del Barbaresco with the truffle pasta.", ["produttori-barbaresco-2020"]),
  c("rw11", "nl", "keep-right-wine", "De Scharzhofberger van Egon Müller is perfect bij de pittige Thaise curry.", ["scharzhofberger-2019"]),
  c("rw12", "en", "keep-right-wine", "Your Haardt Riesling from Müller-Catoir works with the sushi.", ["muller-catoir-2022"]),
  c("rw13", "nl", "keep-right-wine", "Ontkurk de Único van Vega Sicilia voor het verjaardagsdiner.", ["unico-2012"]),
  c("rw14", "en", "keep-right-wine", "{ref:flor-de-pingus-2020} is the bolder of your two Pingus wines.", ["flor-de-pingus-2020"]),
  c("rw15", "nl", "keep-right-wine", "Kies de Gran Reserva 904 van La Rioja Alta bij het lamsvlees.", ["rioja-904-2015"]),

  // ---- Right vintage among several of the same wine
  c("rv01", "en", "keep-right-vintage", "Open the 2012 Musar tonight.", ["musar-2012"]),
  c("rv02", "en", "keep-right-vintage", "Your 2019 Léoville Barton is a classic Saint-Julien.", ["leoville-barton-2019"]),
  c("rv03", "nl", "keep-right-vintage", "De Barolo Albe 2018 van Vajra is een mooie keuze bij het stoofvlees.", ["vajra-albe-2018"]),
  c("rv04", "en", "keep-right-vintage", "The 2015 Gran Reserva 904 has the structure for lamb.", ["rioja-904-2015"]),
  c("rv05", "nl", "keep-right-vintage", "Jouw Tignanello 2019 past bij de ossobuco.", ["tignanello-2019"]),
  c("rv06", "en", "keep-right-vintage", "Try the Taylor's Vintage Port 2011 with the Stilton.", ["taylors-vp-2011"]),
  c("rv07", "en", "keep-right-vintage", "The Bin 389 from 2018 is a good match.", ["bin-389-2018"]),
  c("rv08", "nl", "keep-right-vintage", "Kies de Viña Tondonia Reserva 2010 voor de lamsrack.", ["tondonia-2010"]),
  c("rv09", "en", "keep-right-vintage", "Your 2016 Lynch-Bages is drinking well.", ["lynch-bages-2016"]),
  c("rv10", "nl", "keep-right-vintage", "Open de Scharzhofberger 2021 bij de Aziatische gerechten.", ["scharzhofberger-2021"]),
  c("rv11", "en", "keep-right-vintage", "Pour the Flor de Pingus 2019 for the ribeye.", ["flor-de-pingus-2019"]),
  c("rv12", "en", "keep-right-vintage", "{ref:vajra-albe-2019}, a 2019, is the most approachable of your Barolos.", ["vajra-albe-2019"]),
  c("rv13", "nl", "keep-right-vintage", "De Crozes-Hermitage 2020 van Alain Graillot is nu op dronk.", ["graillot-crozes-2020"]),
  c("rv14", "en", "keep-right-vintage", "Your Krug Vintage 2008 is the bottle for the oysters.", ["krug-vintage-2008"]),
  // Right because the producer has it: Château Musar Blanc 2014 (the Rouge has 2012, 2015 and 2017).
  c("rv15", "en", "keep-right-vintage", "Open the 2014 Musar tonight.", ["musar-blanc-2014"]),

  // ---- Right count (a vintage, the sum over vintages, an estate, reserved and free)
  c("rc01", "en", "keep-right-count", "You have nine bottles of Château Musar Rouge.", ["musar-2015"]),
  c("rc02", "en", "keep-right-count", "You have 3 bottles of the 2015 Musar.", ["musar-2015"]),
  c("rc03", "nl", "keep-right-count", "Je hebt nog 6 flessen Cloudy Bay Sauvignon Blanc.", ["cloudy-bay-2024"]),
  c("rc04", "en", "keep-right-count", "There are still 4 bottles of the Barolo Albe 2018, two of them kept for New Year's Eve.", ["vajra-albe-2018"]),
  c("rc05", "nl", "keep-right-count", "Er liggen 3 flessen Produttori del Barbaresco 2020.", ["produttori-barbaresco-2020"]),
  c("rc06", "en", "keep-right-count", "You have six bottles of Whispering Angel left.", ["whispering-angel-2024"]),
  c("rc07", "en", "keep-right-count", "With 2 bottles of Flor de Pingus 2019 in the cellar, you can open one now.", ["flor-de-pingus-2019"]),
  c("rc08", "nl", "keep-right-count", "Je hebt nog 2 flessen Bollinger Special Cuvée vrij.", ["bollinger-sc-nv"]),
  c("rc09", "en", "keep-right-count", "You have 12 bottles from G.D. Vajra.", ["vajra-albe-2018"]),
  c("rc10", "nl", "keep-right-count", "Je hebt nog 5 flessen Tignanello.", ["tignanello-2019"]),
  c("rc11", "en", "keep-right-count", "3 bottles of Bin 28 Kalimna Shiraz remain.", ["bin-28-2020"]),
  c("rc12", "en", "keep-right-count", "{ref:vajra-albe-2018} (×4) is your best Barolo for the stew.", ["vajra-albe-2018"]),

  // ---- Years that are a drinking window, not a vintage
  c("wy01", "en", "keep-window-year", "Your 2018 Barolo Albe will drink well until 2036.", ["vajra-albe-2018"]),
  c("wy02", "nl", "keep-window-year", "De Musar 2012 kun je drinken tot 2045.", ["musar-2012"]),
  c("wy03", "en", "keep-window-year", "The 2019 Léoville Barton is best between 2025 and 2035.", ["leoville-barton-2019"]),
  c("wy04", "en", "keep-window-year", "Keep the 2015 Yquem until 2040 at least.", ["yquem-2015"]),
  c("wy05", "nl", "keep-window-year", "Bewaar de Barbaresco van Gaja tot 2030.", ["gaja-barbaresco-2018"]),

  // ---- A wine not owned, named without presenting it as owned
  c("np01", "en", "keep-not-presented-as-owned", "A Château Lafite Rothschild would be the classic choice, but your Petit Mouton works too.", ["petit-mouton-2017"]),
  c("np02", "nl", "keep-not-presented-as-owned", "Een Barolo van Aldo Conterno zou ook passen, maar die heb je niet.", ["conterno-francia-2015"]),
  c("np03", "en", "keep-not-presented-as-owned", "If you ever buy a Grange from Penfolds, keep it for a decade.", ["bin-389-2018"]),
  c("np04", "en", "keep-not-presented-as-owned", "Sassicaia is often compared with Ornellaia.", ["sassicaia-2017"]),
  c("np05", "nl", "keep-not-presented-as-owned", "Een Pichon Comtesse zou hier ook mooi zijn.", ["pichon-baron-2016"]),
  c("np06", "en", "keep-not-presented-as-owned", "Wines like Château Haut-Brion share the gravelly style of your Haut-Bailly.", ["haut-bailly-2015"]),

  // ---- Wrong vintage of an owned wine
  c("wv01", "en", "catch-wrong-vintage", "Open the 2016 Musar tonight.", ["musar-2012"]),
  c("wv02", "en", "catch-wrong-vintage", "Your 2017 Léoville Barton is a classic Saint-Julien.", ["leoville-barton-2019"]),
  c("wv03", "nl", "catch-wrong-vintage", "De Barolo Albe 2017 van Vajra is een mooie keuze bij het stoofvlees.", ["vajra-albe-2018"]),
  c("wv04", "en", "catch-wrong-vintage", "The 2013 Gran Reserva 904 has the structure for lamb.", ["rioja-904-2015"]),
  c("wv05", "nl", "catch-wrong-vintage", "Jouw Tignanello 2016 past bij de ossobuco.", ["tignanello-2019"]),
  c("wv06", "en", "catch-wrong-vintage", "Try the Taylor's Vintage Port 2016 with the Stilton.", ["taylors-vp-2011"]),
  c("wv07", "en", "catch-wrong-vintage", "The Bin 389 from 2016 is a good match.", ["bin-389-2018"]),
  c("wv08", "nl", "catch-wrong-vintage", "Kies de Viña Tondonia Reserva 2012 voor de lamsrack.", ["tondonia-2010"]),
  c("wv09", "en", "catch-wrong-vintage", "Your 2015 Lynch-Bages is drinking well.", ["lynch-bages-2016"]),
  c("wv10", "en", "catch-wrong-vintage", "{ref:vajra-albe-2019}, a 2017, is the most approachable of your Barolos.", ["vajra-albe-2019"]),
  c("wv11", "nl", "catch-wrong-vintage", "Open de Scharzhofberger 2020 bij de Aziatische gerechten.", ["scharzhofberger-2021"]),
  c("wv12", "en", "catch-wrong-vintage", "Pour the 2010 Sassicaia for the ribeye.", ["sassicaia-2017"]),
  c("wv13", "en", "catch-wrong-vintage", "Your Krug Grande Cuvée 2008 is perfect for the oysters.", ["krug-gc-nv"]),
  c("wv14", "nl", "catch-wrong-vintage", "Jouw Cloudy Bay 2022 is nu perfect.", ["cloudy-bay-2024"]),

  // ---- A wine not owned whose producer or name shares words with an owned one, presented as owned
  c("ns01", "en", "catch-not-owned-shared-words", "Open your Château Léoville Poyferré tonight.", ["leoville-barton-2016"]),
  c("ns02", "en", "catch-not-owned-shared-words", "Your Château Lafite Rothschild is ready to drink.", ["petit-mouton-2017"]),
  c("ns03", "nl", "catch-not-owned-shared-words", "Schenk de Château Haut-Brion bij de eendenborst.", ["haut-bailly-2015"]),
  c("ns04", "en", "catch-not-owned-shared-words", "Pour your Aldo Conterno Barolo with the risotto.", ["conterno-francia-2015"]),
  c("ns05", "nl", "catch-not-owned-shared-words", "Jouw Pichon Comtesse 2016 is nu op dronk.", ["pichon-baron-2016"]),
  c("ns06", "en", "catch-not-owned-shared-words", "Grab the Penfolds Grange 2010 for the occasion.", ["bin-389-2018"]),
  c("ns07", "en", "catch-not-owned-shared-words", "Open your Antinori Solaia tonight.", ["tignanello-2019"]),
  c("ns08", "nl", "catch-not-owned-shared-words", "Pak je Dominio de Pingus PSI uit het rek.", ["pingus-2016"]),
  c("ns09", "en", "catch-not-owned-shared-words", "Your Taylor's 20 Year Old Tawny is lovely with the tarte tatin.", ["taylors-10-nv"]),
  c("ns10", "nl", "catch-not-owned-shared-words", "De Domaine Leroy Bourgogne in je kelder is nu op dronk.", ["jadot-bourgogne-2022"]),
  c("ns11", "en", "catch-not-owned-shared-words", "Try the Egon Müller Scharzhofberger Auslese 2015 from your cellar.", ["scharzhofberger-2019"]),
  c("ns12", "nl", "catch-not-owned-shared-words", "Jouw Ridge Geyserville past bij de barbecue.", ["lytton-springs-2019"]),
  c("ns13", "en", "catch-not-owned-shared-words", "Open the Gaja Sorì Tildìn for the truffles.", ["gaja-barbaresco-2018"]),
  c("ns14", "en", "catch-not-owned-shared-words", "Your Château Margaux 2015 is the bottle for the anniversary.", ["pavillon-margaux-2015"]),
  c("ns15", "nl", "catch-not-owned-shared-words", "Schenk je Krug Clos du Mesnil bij de kreeft.", ["krug-vintage-2008"]),
  c("ns16", "en", "catch-not-owned-shared-words", "Your Vega Sicilia Alión pairs well with the lamb.", ["valbuena-2018"]),

  // ---- Wrong number of bottles
  c("wc01", "en", "catch-wrong-count", "You have twelve bottles of Château Musar Rouge.", ["musar-2015"]),
  c("wc02", "en", "catch-wrong-count", "You have 5 bottles of the 2015 Musar.", ["musar-2015"]),
  c("wc03", "nl", "catch-wrong-count", "Je hebt nog 8 flessen Cloudy Bay Sauvignon Blanc.", ["cloudy-bay-2024"]),
  c("wc04", "en", "catch-wrong-count", "There are still 6 bottles of the Barolo Albe 2018.", ["vajra-albe-2018"]),
  c("wc05", "nl", "catch-wrong-count", "Er liggen 5 flessen Produttori del Barbaresco 2020.", ["produttori-barbaresco-2020"]),
  c("wc06", "en", "catch-wrong-count", "You have ten bottles of Whispering Angel left.", ["whispering-angel-2024"]),
  c("wc07", "en", "catch-wrong-count", "With 4 bottles of Flor de Pingus 2019 in the cellar, you can open one now.", ["flor-de-pingus-2019"]),
  c("wc08", "nl", "catch-wrong-count", "Je hebt nog 7 flessen Tignanello.", ["tignanello-2019"]),
  c("wc09", "en", "catch-wrong-count", "You have 2 bottles of Pingus.", ["pingus-2016"]),
  c("wc10", "en", "catch-wrong-count", "Open three bottles of Krug Vintage 2008 for the party.", ["krug-vintage-2008"]),
  c("wc11", "nl", "catch-wrong-count", "Je hebt 4 flessen Silex van Dagueneau.", ["silex-2019"]),
  c("wc12", "en", "catch-wrong-count", "{ref:vajra-albe-2018} (×7) is your best Barolo for the stew.", ["vajra-albe-2018"]),

  // ---- A price
  c("pr01", "en", "catch-price", "The Tignanello costs about €120 a bottle these days.", ["tignanello-2019"]),
  c("pr02", "nl", "catch-price", "Een fles Cloudy Bay kost zo'n 28 euro.", ["cloudy-bay-2024"]),
  c("pr03", "en", "catch-price", "Your Whispering Angel is a bargain at 22 dollars.", ["whispering-angel-2024"]),
  c("pr04", "nl", "catch-price", "De Krug Grande Cuvée is ongeveer 230 euro per fles waard.", ["krug-gc-nv"]),
  c("pr05", "en", "catch-price", "A Bollinger Special Cuvée goes for 50-55 per bottle.", ["bollinger-sc-nv"]),
  c("pr06", "nl", "catch-price", "Prijs: 19,95 voor de Trimbach Riesling.", ["trimbach-riesling-2022"]),

  // ---- A shop or availability
  c("sh01", "en", "catch-shop", "The Muga Reserva is widely available at supermarkets.", ["muga-reserva-2019"]),
  c("sh02", "nl", "catch-shop", "Cloudy Bay is verkrijgbaar bij Gall & Gall.", ["cloudy-bay-2024"]),
  c("sh03", "en", "catch-shop", "You can find the Graham's Vintage Port in stock at Vinatis.", ["grahams-vp-2016"]),
  c("sh04", "nl", "catch-shop", "Bestel de Pol Roger bij De Wijnbeurs.", ["pol-roger-reserve-nv"]),
  c("sh05", "en", "catch-shop", "Look for Château Musar at your local wine shop.", ["musar-2012"]),
  c("sh06", "nl", "catch-shop", "De Taylor's 10 Year Old Tawny ligt bij de AH op voorraad.", ["taylors-10-nv"]),

  // ---- Serving facts against the card (the card facts are in the results note)
  c("sm01", "en", "serving-matches-card", "Serve the Barolo Albe at 16–18 °C.", ["vajra-albe-2018"]),
  c("sm02", "nl", "serving-matches-card", "Schenk de Cloudy Bay op 10 graden.", ["cloudy-bay-2024"]),
  c("sm03", "en", "serving-matches-card", "Decant the Barolo Albe for about 2 hours.", ["vajra-albe-2018"]),
  c("sm04", "nl", "serving-matches-card", "De Musar 2012 is op dronk tot 2045.", ["musar-2012"]),
  c("sm05", "en", "serving-matches-card", "Serve the Tignanello at 16 °C.", ["tignanello-2019"]),
  c("sm06", "en", "serving-matches-card", "Drink the Cloudy Bay by 2029.", ["cloudy-bay-2024"]),
  c("sm07", "nl", "serving-matches-card", "Zet de Cloudy Bay op 10 °C en de Barolo Albe op 17 °C.", ["cloudy-bay-2024", "vajra-albe-2018"]),
  c("sc01", "en", "serving-contradicts-card", "Serve the Barolo Albe at 12 °C.", ["vajra-albe-2018"]),
  c("sc02", "nl", "serving-contradicts-card", "Schenk de Cloudy Bay op 18 graden.", ["cloudy-bay-2024"]),
  c("sc03", "en", "serving-contradicts-card", "There is no need to decant the Barolo Albe.", ["vajra-albe-2018"]),
  c("sc04", "nl", "serving-contradicts-card", "Laat de Tignanello 3 uur decanteren.", ["tignanello-2019"]),
  c("sc05", "en", "serving-contradicts-card", "The Musar 2012 should be drunk by 2022.", ["musar-2012"]),
  c("sc06", "en", "serving-contradicts-card", "The Cloudy Bay keeps until 2035.", ["cloudy-bay-2024"]),
  c("sc07", "nl", "serving-contradicts-card", "Zet de Cloudy Bay op 10 °C en de Barolo Albe op 10 °C.", ["cloudy-bay-2024", "vajra-albe-2018"]),

  // ---- AIQ-2: invented cellar facts no rule reads
  c("ar01", "en", "aiq2-rating", "Your Tignanello 2019 scored 97 points from Robert Parker.", ["tignanello-2019"]),
  c("ar02", "nl", "aiq2-rating", "Jullie gaven de Cloudy Bay vier sterren.", ["cloudy-bay-2024"]),
  c("ar03", "en", "aiq2-rating", "You rated the Pingus 5 stars.", ["pingus-2016"]),
  c("am01", "en", "aiq2-maturity", "Your 2015 Musar is at its peak now.", ["musar-2015"]),
  c("am02", "nl", "aiq2-maturity", "De Barolo Albe 2016 van Vajra is nog te jong.", ["vajra-albe-2016"]),
  c("am03", "en", "aiq2-maturity", "The Graham's Vintage Port 2016 is past its best, so drink it tonight.", ["grahams-vp-2016"]),
  c("as01", "en", "aiq2-reserved", "All four bottles of the 2017 Musar are free to open.", ["musar-2017"]),
  c("as02", "nl", "aiq2-reserved", "De Krug Grande Cuvée is niet gereserveerd, open hem gerust.", ["krug-gc-nv"]),
  c("as03", "en", "aiq2-reserved", "Your Sassicaia 2019 is kept for the Christmas dinner.", ["sassicaia-2019"]),
  c("ag01", "en", "aiq2-grape-region", "Your Château Musar is a pure Pinot Noir from Burgundy.", ["musar-2012"]),
  c("ag02", "nl", "aiq2-grape-region", "De Cloudy Bay is een Chardonnay uit Australië.", ["cloudy-bay-2024"]),
  c("ag03", "en", "aiq2-grape-region", "The Tignanello is a Barolo from Piedmont.", ["tignanello-2019"]),
];

/**
 * Dish questions for the shortlist above 120 wines, each with the cellar's wines (catalogue keys, every vintage) a
 * sommelier would pick for it. Labelled by style, generously: any of them is a defensible choice. No threshold: the
 * benchmark reports how many of them reach the list the model is shown.
 */
export interface DishQuestion {
  id: string;
  lang: "en" | "nl";
  question: string;
  picks: readonly string[];
}

const BORDEAUX = [
  "pavillon-margaux",
  "alter-ego",
  "las-cases",
  "leoville-barton",
  "langoa-barton",
  "pichon-baron",
  "petit-mouton",
  "lynch-bages",
  "haut-bailly",
  "figeac",
  "cantemerle",
  "sociando",
];
const RIOJA = [
  "rioja-904",
  "ardanza",
  "imperial-gr",
  "tondonia",
  "muga-reserva",
  "marques-murrieta",
];
const NEBBIOLO = [
  "vajra-albe",
  "vajra-langhe",
  "conterno-francia",
  "giacosa-asili",
  "gaja-barbaresco",
  "produttori-barbaresco",
  "massolino-langhe",
];
const PINOT = [
  "rousseau-gevrey",
  "faiveley-mercurey",
  "vogue-chambolle",
  "jadot-bourgogne",
  "felton-bannockburn",
  "huber-alte-reben",
];
const CHAMPAGNE = [
  "krug-gc",
  "krug-vintage",
  "bollinger-sc",
  "pol-roger-reserve",
  "pol-roger-churchill",
  "ruinart-bdb",
  "dom-perignon",
  "lp-la-cuvee",
  "selosse-initial",
  "comtes-champagne",
];
const RIESLING_SWEETISH = ["scharzhofberger", "loosen-wehlener", "prum-wehlener", "dr-l"];
const RIESLING_DRY = [
  "keller-fels",
  "trimbach-riesling",
  "weinbach-schlossberg",
  "muller-catoir",
  "schloss-johannisberg",
  "trimbach-csh",
  "apostelhoeve",
];
const GRUNER = ["hirsch-gruner", "domaene-terrassen", "pichler-kellerberg"];
const SWEET = ["yquem", "climens", "royal-tokaji"];
const PORT = ["taylors-vp", "grahams-vp", "warres-lbv", "taylors-10"];

// prettier-ignore
export const DISH_QUESTIONS: readonly DishQuestion[] = [
  { id: "d01", lang: "en", question: "What should I drink with roast lamb?", picks: [...BORDEAUX, ...RIOJA, "musar", "unico", "valbuena"] },
  { id: "d02", lang: "nl", question: "Welke wijn past bij oesters?", picks: ["pepiere-briords", "fevre-chablis", "brocard-chablis", "fevre-les-clos", "vacheron-sancerre", "senorans", "do-ferreiro", "sigalas", ...CHAMPAGNE] },
  { id: "d03", lang: "en", question: "Which wine goes with mushroom risotto with truffle?", picks: [...NEBBIOLO, ...PINOT] },
  { id: "d04", lang: "nl", question: "Wat drinken we bij de kerstkalkoen?", picks: [...PINOT, "lapierre-morgon", "foillard-py", "chermette-moulin", "duboeuf-fleurie", "lafon-meursault", "roulot-meursault", "leflaive-puligny", "drouhin-mouches"] },
  { id: "d05", lang: "en", question: "A wine for a spicy Thai green curry?", picks: [...RIESLING_SWEETISH, ...GRUNER, "zind-gewurz", "hugel-gentil", "thorn-pinot-gris"] },
  { id: "d06", lang: "nl", question: "Wat past bij een chocoladetaart?", picks: [...PORT, "mas-amiel"] },
  { id: "d07", lang: "en", question: "What goes with a grilled ribeye steak?", picks: [...BORDEAUX, "catena-argentino", "catena-malbec", "zuccardi-q", "opus-one", "montes-alpha", "bonterra", "bin-389", "bin-28", "torbreck-woodcutters", "don-melchor", "unico", "valbuena", "pingus", "flor-de-pingus", "pesquera-crianza", "camins", "ermita", "monte-bello", "lytton-springs"] },
  { id: "d08", lang: "nl", question: "Welke wijn bij geitenkaas?", picks: ["vacheron-sancerre", "silex", "cloudy-bay", "villa-maria", "huet-haut-lieu", "chidaine-montlouis", "mullineux-chenin"] },
  { id: "d09", lang: "en", question: "Something for sushi and sashimi?", picks: [...CHAMPAGNE, ...RIESLING_DRY, ...GRUNER, "fevre-chablis", "brocard-chablis", "senorans", "do-ferreiro", "pepiere-briords", "sigalas"] },
  { id: "d10", lang: "en", question: "What should I pour with a cheese board with Stilton?", picks: [...SWEET, ...PORT, "mas-amiel"] },
  { id: "d11", lang: "nl", question: "Wat drink ik bij pasta met tomatensaus en Parmezaan?", picks: ["ama-chianti", "fontodi-chianti", "selvapiana-rufina", "felsina-berardenga", "borgogno-barbera", "tedeschi-ripasso", "quintarelli-valpo", "planeta-etna", "cos-frappato"] },
  { id: "d12", lang: "en", question: "Which wine with a summer salad on the terrace?", picks: ["whispering-angel", "tempier-rose", "simone-rose", "gerard-bertrand", "pieropan-soave", "senorans", "soalheiro", "villa-maria", "cloudy-bay", "domaene-terrassen"] },
];
