import { describe, expect, it } from "vitest";
import { normalizeText, WINE_COUNTRIES } from "./cellar";
import { WINE_KNOWLEDGE } from "./pairing-engine/knowledge";
import {
  allPlaces,
  ALSO_WORDS,
  CROSS_BORDER,
  derivePlace,
  fillPlace,
  knownPlace,
  placeContradicts,
  placeIssue,
  type PlaceFields,
} from "./wine-places";

const place = (countryCode: string | null, region: string | null, appellation: string | null) => ({
  countryCode,
  region,
  appellation,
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
