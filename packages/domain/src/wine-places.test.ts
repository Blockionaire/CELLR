import { describe, expect, it } from "vitest";
import { normalizeText, WINE_COUNTRIES } from "./cellar";
import { WINE_KNOWLEDGE } from "./pairing-engine/knowledge";
import {
  allPlaces,
  ALSO_IN,
  ALSO_WORDS,
  broadPlaces,
  CROSS_BORDER,
  derivePlace,
  exactPlace,
  fillPlace,
  knownPlace,
  namesToChoose,
  placeContradicts,
  placeIssue,
  placeSentence,
  wholeOriginNames,
  type PlaceFields,
} from "./wine-places";

const place = (countryCode: string | null, region: string | null, appellation: string | null) => ({
  countryCode,
  region,
  appellation,
});

describe("a name to tell wines apart by", () => {
  it("every broad name is one the table knows, so that a slip in the list shows", () => {
    const known = allPlaces();
    expect([...broadPlaces()].filter((name) => !known.has(name))).toEqual([]);
  });

  it.each([
    ["Barolo Riserva DOCG", "barolo riserva", false],
    ["Rioja DOCa", "rioja", false],
    ["Ribera del Duero Tinto", "ribera del duero", false],
    ["Douro DOC", "douro", false],
    ["Pauillac, Bordeaux", "pauillac bordeaux", false],
    ["Champagne", "champagne", false],
    ["Bordeaux AOC", "bordeaux", false],
    ["Bordeaux", "bordeaux", true],
    ["Bordeaux, France", "bordeaux", true],
    ["Bordeaux France", "bordeaux", true],
    ["Bourgogne", "bourgogne", true],
    ["Toscana", "toscana", true],
    ["Toscana IGT", "toscana", false],
    ["Spain", "spain", true],
    ["Rioja, Spain", "rioja", false],
    ["Stellenbosch, South Africa", "stellenbosch", false],
    // a broad name that is the whole origin on the labels that carry it, under one name
    ["Western Cape", "western cape", false],
    ["W.O. Western Cape", "western cape", false],
    ["WO Western Cape", "western cape", false],
    ["Wine of Origin Western Cape", "western cape", false],
    ["Western Cape, South Africa", "western cape", false],
    ["Coastal Region", "coastal region", false],
    ["California", "california", false],
    ["California, USA", "california", false],
    ["California USA", "california", false],
    ["Oregon", "oregon", false],
    ["Washington State", "washington", false],
    ["Central Coast", "central coast", false],
    ["Mendoza, Argentina", "mendoza", false],
    ["Valle Central", "valle central", false],
    ["South Australia", "south australia", false],
    ["South Eastern Australia", "south eastern australia", false],
    ["South East Australia", "south eastern australia", false],
    ["Burgenland", "burgenland", false],
    ["Niederösterreich", "niederosterreich", false],
    ["Lower Austria", "niederosterreich", false],
    ["Vin de France", "vin de france", false],
  ])("%s", (text, key, broad) => {
    expect(exactPlace(text)).toEqual({ key, broad });
  });

  it("every spelling of a whole origin is one the table knows", () => {
    for (const key of ["california", "western cape", "niederosterreich", "vin de france"]) {
      const names = wholeOriginNames(key);
      expect(names).toContain(key);
      expect(names.filter((name) => !allPlaces().has(name))).toEqual([]);
    }
    expect(wholeOriginNames("bordeaux")).toEqual([]);
  });
});

describe("the table", () => {
  it("is written as the lookup reads it, and every country is one a person can choose or is only known", () => {
    const wrong = [...allPlaces().keys()].filter((name) => normalizeText(name) !== name);
    expect(wrong).toEqual([]);
    const elsewhere = new Set(["MK", "RS", "VE", "MA"]); // in the cross-border list only
    for (const { countries } of allPlaces().values())
      for (const c of countries)
        expect((WINE_COUNTRIES as readonly string[]).includes(c) || elsewhere.has(c)).toBe(true);
  });

  it("keeps the names of more than one country, and the words, apart from the names that decide", () => {
    for (const name of Object.keys(CROSS_BORDER)) {
      expect(CROSS_BORDER[name]!.length, name).toBeGreaterThan(1);
      expect(knownPlace(name)).toMatchObject({ countries: CROSS_BORDER[name], word: false });
    }
    for (const name of Object.keys(ALSO_WORDS)) {
      expect(name in CROSS_BORDER, name).toBe(false);
      expect(knownPlace(name)).toMatchObject({ word: true });
    }
  });

  it("agrees with the pairing engine's knowledge about every place both know", () => {
    // Label words that say how a wine is made or sweet, estates, vineyards and countries: no places here.
    const unknown = new Set<string>();
    for (const rule of WINE_KNOWLEDGE.rules) {
      if (!rule.country || (rule.kind !== "appellation" && rule.kind !== "region")) continue;
      for (const name of rule.names) {
        const known = knownPlace(name);
        if (known) expect(known.countries, name).toContain(rule.country);
        else unknown.add(name);
      }
    }
    for (const name of ["barolo", "rioja", "napa valley", "wachau", "nemea", "stellenbosch"])
      expect(unknown.has(name), name).toBe(false);
    // a new appellation in the knowledge belongs in the table too: this only grows with label words
    expect(unknown.size).toBeLessThanOrEqual(165);
  });
});

describe("a country that is not where the names are", () => {
  it("points at the country and offers the right one", () => {
    expect(placeIssue(place("DE", "Alsace", null))).toEqual({
      field: "countryCode",
      kind: "differs",
      because: "Alsace",
      options: ["FR"],
      word: false,
    });
    // a Swiss region read with Germany
    for (const region of ["Valais", "Wallis", "Graubünden", "Zürich", "Thurgau", "Neuchâtel"])
      expect(placeIssue(place("DE", region, null)), region).toMatchObject({
        field: "countryCode",
        kind: "differs",
        options: ["CH"],
      });
    // the appellation says more than the region field
    expect(placeIssue(place("IT", "Unknown Hills", "Pauillac"))).toMatchObject({
      because: "Pauillac",
      options: ["FR"],
    });
  });

  it("offers every country a cross-border name can be in, when the one given is none of them", () => {
    expect(placeIssue(place("US", "Mosel", null))).toMatchObject({
      kind: "differs",
      options: ["DE", "LU", "FR"],
    });
  });

  it("reads the name through legal words, quality words, accents and lists", () => {
    for (const text of [
      "Appellation Margaux Contrôlée",
      "Appellation d'Origine Protégée Margaux",
      "MARGAUX AOC",
      "Pauillac, Bordeaux",
      "Saint-Émilion Grand Cru Classé",
      "Puligny-Montrachet 1er Cru",
      "IGP Pays d'Oc",
    ])
      expect(knownPlace(text)?.countries, text).toEqual(["FR"]);
    expect(knownPlace("Barolo DOCG")?.countries).toEqual(["IT"]);
    expect(knownPlace("Rioja Denominación de Origen Calificada")?.countries).toEqual(["ES"]);
    expect(knownPlace("Rioja, Barolo")).toBeNull(); // contradicts itself: decides nothing
  });
});

describe("a name that is not one country's place", () => {
  it.each([
    // each once decided a country it should not have (review of #425)
    ["Patagonia", "CL", ["AR", "CL"]],
    ["Zuid-Limburg", "BE", ["NL", "BE"]],
    ["Heuvelland", "NL", ["BE", "NL"]],
    ["Mergelland", "BE", ["NL", "BE"]],
    ["Vin Santo", "GR", ["IT", "GR"]],
    ["Vinsanto", "IT", ["GR", "IT"]],
    ["Geneva", "US", ["CH", "US"]],
    ["Neuenburg", "DE", ["CH", "DE"]],
  ])("%s: asked, and right with %s", (name, other, options) => {
    expect(derivePlace(place(null, name, null)).countryCode).toBeNull();
    expect(placeIssue(place(null, name, null))).toMatchObject({ kind: "open", options });
    expect(placeIssue(place(other, name, null))).toBeNull();
  });

  it.each([
    ["Tawny Port", "US"],
    ["Ruby Port", "AU"],
    ["Vintage Port", "ZA"],
    ["White Port", "AU"],
    ["Port Wine", "US"],
    ["Madeira Wine", "US"],
    ["Orange", "FR"],
    ["Orange", "GE"],
    ["Hermitage", "AU"],
    ["Crémant", "DE"],
    ["Crémant", "BE"],
    ["Alicante", "IT"],
  ])("%s is also a style or a grape: nothing worked out, nothing wrong with %s", (name, other) => {
    for (const fields of [place(null, name, null), place(null, null, name)])
      expect(derivePlace(fields)).toEqual({ countryCode: null, region: null });
    expect(placeIssue(place(other, null, name))).toBeNull();
  });

  it("Hermitage and Crémant with their legal words are the place", () => {
    expect(derivePlace(place(null, null, "Hermitage AOC"))).toEqual({
      countryCode: "FR",
      region: "Rhône",
    });
    expect(placeIssue(place("DE", "Pfalz", "Crémant"))).toBeNull();
    expect(derivePlace(place(null, null, "Crémant d'Alsace")).countryCode).toBe("FR");
  });

  it("means its own country when none is given, and is not wrong with the other one that carries it", () => {
    for (const [name, others] of Object.entries(ALSO_IN)) {
      const known = knownPlace(name)!;
      expect(known, name).toMatchObject({ word: false, also: others });
      // (a place of two countries still leaves the choice)
      const own = known.countries.length === 1 ? known.countries[0] : null;
      expect(derivePlace(place(null, name, null)).countryCode, name).toBe(own);
      for (const c of others) expect(placeIssue(place(c, name, null)), `${name} ${c}`).toBeNull();
      // but a profile does not fill that other country in by itself
      for (const c of others)
        expect(fillPlace(place(null, name, null), place(c, null, null))).toEqual({});
    }
    expect(placeIssue(place("CH", "Neuchâtel", "Jura"))).toBeNull();
    expect(placeIssue(place("DE", "Rioja", null))).toMatchObject({ options: ["ES"] });
  });

  it("follows the country the text itself names", () => {
    for (const [text, country] of [
      ["Patagonia – Chile", "CL"],
      ["Rioja, Argentina", "AR"],
      ["Rioja, Spanje", "ES"],
      ["Tawny Port, Australia", "AU"],
      ["Champagne, France", "FR"],
    ] as const)
      expect(derivePlace(place(null, text, null)).countryCode, text).toBe(country);
    expect(knownPlace("Barolo, France")).toBeNull(); // contradicts itself: decides nothing
    expect(knownPlace("France")).toBeNull(); // a country is no region
  });
});

describe("names as people here write them", () => {
  it.each([
    ["Elzas", "FR"],
    ["Bourgondië", "FR"],
    ["Burgund", "FR"],
    ["Toscane", "IT"],
    ["Toskana", "IT"],
    ["Sicilië", "IT"],
    ["Apulië", "IT"],
    ["Zuid-Tirol", "IT"],
    ["Catalonië", "ES"],
    ["Palts", "DE"],
    ["Californië", "US"],
    ["Westkaap", "ZA"],
    ["D.O.Ca. Rioja", "ES"],
    ["A.O.C. Margaux", "FR"],
    ["Barolo D.O.C.G.", "IT"],
    ["D.O. Cava", "ES"],
    ["Vin de Pays d'Oc", "FR"],
    ["Pays d'Oc I.G.P.", "FR"],
    ["Vino de la Tierra de Castilla", "ES"],
    ["Vino de la Tierra", "ES"],
    ["Qualitätswein Pfalz", "DE"],
  ])("%s is in %s", (name, country) => {
    expect(knownPlace(name)?.countries).toEqual([country]);
  });
  it("Elzas with Germany is what people complained about: said, and never filled in", () => {
    expect(placeIssue(place("DE", "Elzas", null))).toMatchObject({
      kind: "differs",
      options: ["FR"],
    });
    expect(fillPlace(place(null, "Elzas", null), place("DE", "Pfalz", null))).toEqual({});
    expect(placeIssue(place("FR", "Bourgondië", "Meursault"))).toBeNull();
    expect(placeIssue(place("IT", "Toscane", "Chianti Classico"))).toBeNull();
    expect(placeIssue(place(null, "Moezel", null))).toMatchObject({ options: ["DE", "LU", "FR"] });
  });
  it("names the choice the same way everywhere", () => {
    expect(namesToChoose(["Duitsland", "Luxemburg", "Frankrijk"], "nl")).toBe(
      "Duitsland, Luxemburg of Frankrijk",
    );
    expect(namesToChoose(["France", "Luxembourg"], "en")).toBe("France or Luxembourg");
    expect(namesToChoose(["France"], "en")).toBe("France");
  });
});

describe("an appellation of two regions", () => {
  it("names no region: Colli di Luni, Orvieto", () => {
    expect(placeIssue(place("IT", "Toscana", "Colli di Luni"))).toBeNull();
    expect(placeIssue(place("IT", "Lazio", "Orvieto Classico"))).toBeNull();
    expect(derivePlace(place(null, null, "Orvieto"))).toEqual({ countryCode: "IT", region: null });
  });
});

describe("a region the appellation is not in", () => {
  it("points at the region: Crémant du Jura is not in Alsace", () => {
    expect(placeIssue(place("FR", "Alsace", "Crémant du Jura"))).toEqual({
      field: "region",
      kind: "differs",
      because: "Crémant du Jura",
      options: ["Jura"],
      word: false,
    });
  });
  it("leaves neighbours that may carry each other's name alone", () => {
    expect(placeIssue(place("FR", "Bourgogne", "Fleurie"))).toBeNull();
    expect(placeIssue(place("FR", "Vallée du Rhône", "Luberon"))).toBeNull();
    expect(placeIssue(place("FR", "Burgundy", "Meursault"))).toBeNull();
  });
  it("asks for the country first, then the region, when the two are in different countries", () => {
    const both = place(null, "Toscana", "Pauillac");
    expect(placeIssue(both)).toMatchObject({
      field: "countryCode",
      kind: "open",
      options: ["FR", "IT"],
    });
    expect(derivePlace(both)).toEqual({ countryCode: null, region: null });
    expect(placeIssue({ ...both, countryCode: "FR" })).toMatchObject({
      field: "region",
      options: ["Bordeaux"],
    });
  });
});

describe("no country given", () => {
  it("follows from a name that is in one country", () => {
    expect(derivePlace(place(null, "Alsace", null))).toEqual({ countryCode: "FR", region: null });
    expect(derivePlace(place(null, null, "Pauillac"))).toEqual({
      countryCode: "FR",
      region: "Bordeaux",
    });
    // the other name settles what one name leaves open
    expect(derivePlace(place(null, "Tokaj", "Tokaji Aszú")).countryCode).toBe("HU");
  });

  it("is never guessed from a name of more than one country: the person is asked", () => {
    for (const [name, countries] of Object.entries(CROSS_BORDER)) {
      for (const fields of [place(null, name, null), place(null, null, name)]) {
        expect(derivePlace(fields), name).toEqual({ countryCode: null, region: null });
        const issue = placeIssue(fields);
        expect(issue, name).toMatchObject({ field: "countryCode", kind: "open", word: false });
        expect(countries, name).toEqual(expect.arrayContaining([...issue!.options]));
      }
      for (const c of countries)
        expect(placeIssue(place(c, name, null)), `${name} ${c}`).toBeNull();
    }
  });

  it("is never worked out from a word: Muscat, Champagne, Port", () => {
    for (const name of Object.keys(ALSO_WORDS)) {
      expect(derivePlace(place(null, name, null)), name).toEqual({
        countryCode: null,
        region: null,
      });
      // and it contradicts no country: a Californian "Champagne", an Australian "Port"
      expect(placeIssue(place("AU", name, null)), name).toBeNull();
    }
    expect(placeIssue(place(null, "Champagne", null))).toMatchObject({
      options: ["FR"],
      word: true,
    });
    expect(placeIssue(place(null, "Port", null))).toMatchObject({ options: ["PT"], word: true });
    expect(placeIssue(place(null, "Muscat", null))).toBeNull();
    // the legal term beside it makes it the place
    expect(derivePlace(place(null, null, "Champagne AOC")).countryCode).toBe("FR");
  });

  it("says nothing about a name we do not know", () => {
    const unknown = place(null, "Somewhere Hills", "Clos Inconnu");
    expect(placeIssue(unknown)).toBeNull();
    expect(derivePlace(unknown)).toEqual({ countryCode: null, region: null });
  });
});

describe("ordinary wines", () => {
  const ordinary: [string, string | null, string | null][] = [
    ["FR", "Bordeaux", "Pauillac"],
    ["FR", "Médoc", "Haut-Médoc"],
    ["FR", "Bourgogne", "Gevrey-Chambertin 1er Cru"],
    ["FR", "Burgundy", "Chablis"],
    ["FR", "Champagne", "Champagne Grand Cru"],
    ["FR", "Alsace", "Alsace Grand Cru"],
    ["FR", "Loire", "Sancerre"],
    ["FR", "Vallée du Rhône", "Châteauneuf-du-Pape"],
    ["FR", "Languedoc-Roussillon", "Minervois"],
    ["FR", null, "Vin de France"],
    ["IT", "Piedmont", "Barolo"],
    ["IT", "Toscana", "Chianti Classico Riserva"],
    ["IT", "Tuscany", "Bolgheri Superiore"],
    ["IT", "Veneto", "Amarone della Valpolicella Classico"],
    ["IT", "Friuli", "Prosecco DOC"],
    ["IT", "Sicily", "Etna Rosso"],
    ["ES", "Rioja", "Rioja Reserva"],
    ["ES", "Castilla y León", "Ribera del Duero"],
    ["ES", "Catalunya", "Priorat"],
    ["ES", "Penedès", "Cava"],
    ["PT", "Douro", "Porto"],
    ["PT", "Alentejo", null],
    ["DE", "Mosel", "Piesporter Goldtröpfchen"],
    ["DE", "Baden", null],
    ["AT", "Niederösterreich", "Wachau"],
    ["CH", "Valais", "Fendant"],
    ["US", "California", "Napa Valley"],
    ["AR", "Mendoza", "Valle de Uco"],
    ["AU", "South Australia", "Barossa Valley"],
    ["NZ", "Marlborough", "Wairau Valley"],
    ["ZA", "Western Cape", "Stellenbosch"],
    ["CL", "Central Valley", "Maipo Valley"],
    ["HU", "Tokaj", "Tokaji Aszú"],
    ["US", "California", "California Champagne"],
  ];
  it.each(ordinary)("%s · %s · %s passes untouched", (country, region, appellation) => {
    const fields = place(country, region, appellation);
    expect(placeIssue(fields)).toBeNull();
    expect(derivePlace(fields).countryCode).toBeNull();
    if (region) expect(derivePlace(fields).region).toBeNull();
  });
});

describe("what a profile may fill in, as one place", () => {
  const fill = (known: PlaceFields, offered: PlaceFields) => fillPlace(known, offered);
  it("fills what is empty when both mean the same place", () => {
    expect(fill(place("FR", "Bordeaux", null), place("FR", "Bordeaux", "Pauillac"))).toEqual({
      appellation: "Pauillac",
    });
    expect(fill(place(null, "Burgundy", null), place("FR", "Bourgogne", "Volnay"))).toEqual({
      countryCode: "FR",
      appellation: "Volnay",
    });
    expect(fill(place(null, null, null), place("ES", "Rioja", null))).toEqual({
      countryCode: "ES",
      region: "Rioja",
    });
    expect(
      fill(place("US", "Napa Valley", null), place("US", "California", "Napa Valley")),
    ).toEqual({
      appellation: "Napa Valley",
    });
  });
  it("fills nothing when the AI means another place than the label", () => {
    // the reported case: a French region from the label, another country from the profile
    expect(fill(place(null, "Alsace", null), place("DE", "Pfalz", null))).toEqual({});
    expect(fill(place(null, "Alsace", null), place("DE", null, null))).toEqual({});
    expect(fill(place("FR", "Alsace", null), place("FR", "Bordeaux", "Pauillac"))).toEqual({});
    expect(fill(place("FR", null, null), place("IT", "Toscana", null))).toEqual({});
    expect(fill(place("ES", "Rioja", null), place("ES", "Navarra", "Navarra"))).toEqual({});
  });
  it("fills nothing from an answer that contradicts itself", () => {
    expect(fill(place(null, null, null), place("DE", "Alsace", null))).toEqual({});
    expect(fill(place(null, null, null), place("FR", "Alsace", "Pauillac"))).toEqual({});
  });
  it("adds no name beside one it cannot compare", () => {
    expect(fill(place(null, "Somewhere", null), place("FR", "Bordeaux", "Pauillac"))).toEqual({});
    // a country alone contradicts nothing there
    expect(fill(place(null, "Somewhere", null), place("FR", null, null))).toEqual({
      countryCode: "FR",
    });
  });
  it("never leaves a place that contradicts itself", () => {
    const names = [...allPlaces().keys()].filter((_, i) => i % 41 === 0);
    for (const have of names)
      for (const give of names) {
        const known = place(null, have, null);
        const patch = fill(known, place("FR", null, give));
        expect(placeContradicts({ ...known, ...patch }), `${have} + ${give}`).toBe(false);
      }
  });
});

describe("names that say less than they seem to", () => {
  it("takes Moselle for a style as well: an Australian or American one is not wrong", () => {
    for (const country of ["AU", "US"])
      expect(placeIssue(place(country, "Moselle", null)), country).toBeNull();
    expect(derivePlace(place(null, "Moselle", null)).countryCode).toBeNull();
    expect(placeIssue(place(null, "Moselle", null))).toMatchObject({
      word: true,
      options: ["LU", "FR", "DE"],
    });
  });

  it("offers Italy or the United States for Piedmont, and fills nothing in", () => {
    expect(placeIssue(place(null, "Piedmont", null))).toMatchObject({
      kind: "open",
      options: ["IT", "US"],
    });
    expect(derivePlace(place(null, "Piedmont", null)).countryCode).toBeNull();
    expect(derivePlace(place(null, "Piemonte", null)).countryCode).toBe("IT");
    expect(derivePlace(place(null, "Piedmont", "Barolo")).countryCode).toBe("IT");
  });

  it.each([
    ["MX", "Jerez"],
    ["PT", "Faro"],
    ["FR", "Nizza"],
    ["AU", "Wellington"],
  ])("never calls %s wrong for %s", (country, name) => {
    expect(placeIssue(place(country, name, null))).toBeNull();
    expect(placeIssue(place("DE", name, null))).toMatchObject({ kind: "differs" });
  });

  it("knows Oc only behind the legal words", () => {
    expect(placeIssue(place("US", "OC", null))).toBeNull();
    expect(derivePlace(place(null, "Oc", null)).countryCode).toBeNull();
    for (const text of ["IGP Oc", "Vin de Pays d'Oc", "Pays d'Oc"])
      expect(derivePlace(place(null, null, text)).countryCode, text).toBe("FR");
  });
});

describe("the sentence for what does not fit", () => {
  const sentence = (...fields: Parameters<typeof place>) =>
    placeSentence(placeIssue(place(...fields))!);
  it("does not say that Beaujolais is in Beaujolais", () => {
    expect(sentence("FR", "Rhône", "Beaujolais")).toBe("itself");
    expect(sentence("FR", "Rhône", "Beaujolais AOC")).toBe("itself");
    expect(sentence("FR", "Rhône", "Fleurie")).toBe("region");
  });
  it("is otherwise the one of the country", () => {
    expect(sentence("DE", "Alsace", null)).toBe("differs");
    expect(sentence(null, "Patagonia", null)).toBe("open");
    expect(sentence(null, "Champagne", null)).toBe("word");
  });
});
