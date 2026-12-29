import { describe, expect, it } from "vitest";
import {
  checkedWineIdentity,
  compareIdentities,
  IDENTITY_RULES,
  identityKey,
  labelProblems,
  type CheckedWineIdentity,
  type ConfirmedWineFacts,
  type IdentityResult,
} from "./checked-identity";
import { STYLE_TERMS } from "./label-text";

// Every wine here is invented.
const NOW = new Date("2026-12-29T12:00:00Z");
const RIOJA: ConfirmedWineFacts = {
  producer: "Bodegas Peñasol",
  name: "Gran Reserva",
  type: "red",
  colour: null,
  countryCode: "ES",
  region: null,
  appellation: "Rioja",
  year: 2019,
  nonVintage: false,
  volumeMl: 750,
  volumeStated: true,
  release: null,
};
const BRUT: ConfirmedWineFacts = {
  ...RIOJA,
  producer: "Maison Fauvrelle",
  name: "Brut",
  type: "sparkling",
  colour: "white",
  countryCode: "FR",
  appellation: "Champagne",
  year: null,
  nonVintage: true,
};
const PORT: ConfirmedWineFacts = {
  ...RIOJA,
  producer: "Quinta do Solnado",
  name: "Tawny",
  type: "fortified",
  colour: "red",
  countryCode: "PT",
  appellation: "Porto",
  year: null,
  nonVintage: true,
};
const of = (base: ConfirmedWineFacts, over: Partial<ConfirmedWineFacts> = {}) =>
  checkedWineIdentity({ ...base, ...over }, NOW);
const identityOf = (result: IdentityResult): CheckedWineIdentity => {
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.identity;
};

describe("an identity exists only when every part of it is known", () => {
  it("a complete wine has one, with nothing of a person in it", () => {
    expect(identityOf(of(RIOJA))).toEqual({
      rules: IDENTITY_RULES,
      producer: "Bodegas Peñasol",
      name: "Gran Reserva",
      region: null,
      appellation: "Rioja",
      release: null,
      countryCode: "ES",
      type: "red",
      colour: "red",
      vintage: 2019,
      volumeMl: 750,
      match: { producer: "bodegas penasol", name: "gran reserva", place: "rioja", release: null },
    });
  });

  it.each<[string, ConfirmedWineFacts, Partial<ConfirmedWineFacts>, string, string]>([
    ["no year is not non-vintage", RIOJA, { year: null }, "vintage", "missing"],
    ["a year and non-vintage", RIOJA, { nonVintage: true }, "vintage", "contradiction"],
    ["a harvest still to come", RIOJA, { year: 2027 }, "vintage", "implausible"],
    ["half a year", RIOJA, { year: 2019.5 }, "vintage", "implausible"],
    ["another year in the name", RIOJA, { name: "Reserva 2018" }, "vintage", "contradiction"],
    ["a year in the name of an NV", BRUT, { name: "Brut 2012" }, "vintage", "contradiction"],
    ["750 ml by default", RIOJA, { volumeStated: false }, "size", "assumed"],
    ["no size", RIOJA, { volumeMl: null }, "size", "missing"],
    ["centilitres for millilitres", RIOJA, { volumeMl: 75 }, "size", "implausible"],
    ["no producer", RIOJA, { producer: "  " }, "producer", "missing"],
    ["a name of signs only", RIOJA, { name: "***" }, "name", "missing"],
    ["a name that goes on", RIOJA, { name: "a".repeat(161) }, "name", "too_long"],
    [
      "no country, and no place",
      RIOJA,
      { countryCode: null, appellation: null },
      "country",
      "missing",
    ],
    ["a country the app does not have", RIOJA, { countryCode: "XX" }, "country", "implausible"],
    ["Rioja in France", RIOJA, { countryCode: "FR" }, "country", "contradiction"],
    [
      "Pauillac in Alsace",
      BRUT,
      { appellation: "Pauillac", region: "Alsace" },
      "place",
      "contradiction",
    ],
    ["no place", RIOJA, { appellation: null }, "place", "missing"],
    ["only a region", RIOJA, { countryCode: "FR", appellation: "Bordeaux" }, "place", "too_broad"],
    [
      "only a region, in its own field",
      RIOJA,
      { countryCode: "IT", appellation: null, region: "Tuscany" },
      "place",
      "too_broad",
    ],
    [
      "a region with its country",
      RIOJA,
      { countryCode: "FR", appellation: "Bordeaux, France" },
      "place",
      "too_broad",
    ],
    ["a country for a place", RIOJA, { appellation: null, region: "Spain" }, "place", "too_broad"],
    [
      "the year a solera began as the harvest",
      PORT,
      { name: "Solera 1927", year: 1927, nonVintage: false },
      "vintage",
      "contradiction",
    ],
    ["no type", RIOJA, { type: null }, "type", "missing"],
    ["a sparkling wine without a colour", BRUT, { colour: null }, "colour", "missing"],
    ["a red wine said to be white", RIOJA, { colour: "white" }, "colour", "contradiction"],
    [
      "a white Barolo",
      RIOJA,
      { type: "white", countryCode: "IT", appellation: "Barolo" },
      "type",
      "contradiction",
    ],
    ["a still Brut", RIOJA, { type: "white", name: "Brut Nature" }, "type", "contradiction"],
    ["a white Brut Rosé", BRUT, { name: "Brut Rosé" }, "colour", "contradiction"],
    ["a red White Port", PORT, { name: "White" }, "colour", "contradiction"],
  ])("%s", (_, base, over, field, reason) => {
    const result = of(base, over);
    expect(result.ok ? [] : result.problems).toContainEqual({ field, reason });
  });

  it.each<[string, ConfirmedWineFacts, Partial<ConfirmedWineFacts>]>([
    ["a white from black grapes", BRUT, { name: "Blanc de Noirs" }],
    [
      "an orange wine that names its white grape",
      RIOJA,
      { type: "orange", name: "Blanco Macerado" },
    ],
    [
      "a colour that is the producer's name",
      RIOJA,
      { producer: "Finca Blanco", name: "Blanco Reserva" },
    ],
    [
      "a colour that is the place's name",
      BRUT,
      { appellation: null, region: "Red Hill", name: "Red Hill Brut" },
    ],
    ["a year of before 1900 in the name", RIOJA, { name: "Cuvée 1872" }],
    ["a solera, non-vintage", PORT, { name: "Solera 1927" }],
    ["a solera, with a harvest", RIOJA, { name: "Solera desde 1927" }],
    [
      "a region said to be the appellation",
      RIOJA,
      { countryCode: "IT", appellation: "Toscana IGT" },
    ],
    [
      "a region whose name is the appellation",
      RIOJA,
      { type: "white", name: "Riesling", countryCode: "FR", appellation: "Alsace" },
    ],
    [
      "a region beside the appellation",
      RIOJA,
      { countryCode: "FR", region: "Bordeaux", appellation: "Pauillac" },
    ],
  ])("is no contradiction: %s", (_, base, over) => {
    expect(of(base, over)).toMatchObject({ ok: true });
  });

  it("the country follows from a place that is in one country only", () => {
    expect(identityOf(of(RIOJA, { countryCode: null })).countryCode).toBe("ES");
  });

  it("the wine's own vintage is no part of its name", () => {
    expect(identityOf(of(RIOJA, { name: "Gran Reserva 2019" })).name).toBe("Gran Reserva");
    expect(identityOf(of(BRUT, { name: "Brut NV" })).name).toBe("Brut");
    expect(identityOf(of(RIOJA, { name: "2019" })).name).toBe("2019");
    expect(identityOf(of(PORT, { name: "Solera 1927 NV" })).name).toBe("Solera 1927");
  });

  it("a disgorgement is no release, and a base year no harvest", () => {
    for (const release of ["Dégorgé en mars 2023", "Base 2018", "Tirage 2019"])
      expect(identityOf(of(BRUT, { release })).release).toBeNull();
    for (const release of ["Base 2018 Edition 12", "Base Nord", "Release 2018"])
      expect(identityOf(of(BRUT, { release })).release).toBe(release);
    expect(identityOf(of(BRUT, { name: "Brut Base 2018" })).name).toBe("Brut Base 2018");
  });

  it("a lot code is no release", () => {
    expect(identityOf(of(BRUT, { release: "L 240117" })).release).toBeNull();
    for (const release of ["Lot 21", "Lot 2019", "L 2020"])
      expect(identityOf(of(BRUT, { release })).release).toBe(release);
  });
});

describe("whether two are exactly the same wine", () => {
  type Row = [
    string,
    ConfirmedWineFacts,
    Partial<ConfirmedWineFacts>,
    Partial<ConfirmedWineFacts>,
    string,
    string | null,
  ];
  it.each<Row>([
    ["the same", RIOJA, {}, {}, "same", null],
    ["an accent and a capital", RIOJA, {}, { producer: "BODEGAS PENASOL" }, "same", null],
    ["the year in the name", RIOJA, {}, { name: "Gran Reserva 2019" }, "same", null],
    ["the legal words of the place", RIOJA, {}, { appellation: "Rioja DOCa" }, "same", null],
    [
      "the place in the other field",
      RIOJA,
      {},
      { appellation: null, region: "Rioja" },
      "same",
      null,
    ],
    ["another year", RIOJA, {}, { year: 2020 }, "different", "vintage"],
    ["a year and non-vintage", BRUT, {}, { year: 2015, nonVintage: false }, "different", "vintage"],
    ["non-vintage and no year read", BRUT, {}, { nonVintage: false }, "unresolved", "vintage"],
    ["a magnum", RIOJA, {}, { volumeMl: 1500 }, "different", "size"],
    ["a size by default", RIOJA, {}, { volumeStated: false }, "unresolved", "size"],
    ["Reserva and Gran Reserva", RIOJA, {}, { name: "Reserva" }, "different", "name"],
    ["Brut and Brut Rosé", BRUT, {}, { name: "Brut Rosé", colour: "rose" }, "different", "colour"],
    ["Brut and Extra Brut", BRUT, {}, { name: "Extra Brut" }, "different", "name"],
    ["Brut and Blanc de Noirs", BRUT, {}, { name: "Brut Blanc de Noirs" }, "different", "name"],
    [
      "one star and two",
      RIOJA,
      { name: "Auslese *" },
      { name: "Auslese **" },
      "unresolved",
      "name",
    ],
    [
      "a cuvée with another number",
      RIOJA,
      { name: "Cuvée 7" },
      { name: "Cuvée 8" },
      "different",
      "name",
    ],
    ["another house", RIOJA, {}, { producer: "Bodegas Montesol" }, "different", "producer"],
    [
      "a slipped letter in the house",
      RIOJA,
      {},
      { producer: "Bodegas PenasoI" },
      "unresolved",
      "producer",
    ],
    [
      "the house without its estate word",
      RIOJA,
      {},
      { producer: "Peñasol" },
      "unresolved",
      "producer",
    ],
    [
      "the house again in the name",
      RIOJA,
      {},
      { name: "Peñasol Gran Reserva" },
      "unresolved",
      "name",
    ],
    [
      "alike by name, another year",
      RIOJA,
      {},
      { producer: "Peñasol", year: 2018 },
      "different",
      "vintage",
    ],
    [
      "another release",
      BRUT,
      { release: "Release 11" },
      { release: "Release 12" },
      "different",
      "release",
    ],
    ["one release not read", BRUT, { release: "Release 11" }, {}, "unresolved", "release"],
    [
      "a release said another way",
      BRUT,
      { release: "Edition 172" },
      { release: "172ème Édition" },
      "unresolved",
      "release",
    ],
    [
      "a place inside the other",
      RIOJA,
      { countryCode: "FR", appellation: "Pauillac" },
      { countryCode: "FR", appellation: "Bordeaux" },
      "unresolved",
      "place",
    ],
    [
      "a place in another region",
      RIOJA,
      { countryCode: "FR", appellation: "Pauillac" },
      { countryCode: "FR", appellation: "Cahors" },
      "different",
      "place",
    ],
    ["a place on one side only", RIOJA, {}, { appellation: null }, "unresolved", "place"],
    [
      "no place on either",
      RIOJA,
      { appellation: null },
      { appellation: null },
      "unresolved",
      "place",
    ],
    [
      "only a region on both",
      RIOJA,
      { countryCode: "FR", appellation: "Bordeaux" },
      { countryCode: "FR", appellation: "Bordeaux" },
      "unresolved",
      "place",
    ],
    [
      "Barolo and Barolo Riserva",
      RIOJA,
      { name: "Vigna Lunga", countryCode: "IT", appellation: "Barolo DOCG" },
      { name: "Vigna Lunga", countryCode: "IT", appellation: "Barolo Riserva DOCG" },
      "unresolved",
      "place",
    ],
    [
      "a Crianza and a Reserva, said with the place",
      RIOJA,
      { name: "Tinto", appellation: "Ribera del Duero Crianza" },
      { name: "Tinto", appellation: "Ribera del Duero Reserva" },
      "unresolved",
      "place",
    ],
    [
      "Cava and Cava Gran Reserva",
      BRUT,
      { countryCode: "ES", appellation: "Cava" },
      { countryCode: "ES", appellation: "Cava Gran Reserva" },
      "unresolved",
      "place",
    ],
    [
      "a grand cru champagne",
      BRUT,
      {},
      { appellation: "Champagne Grand Cru" },
      "unresolved",
      "place",
    ],
    [
      "the colour said with the place",
      RIOJA,
      { appellation: "Ribera del Duero" },
      { appellation: "Ribera del Duero Tinto" },
      "same",
      null,
    ],
    [
      "Lot 2019 and Lot 2020",
      BRUT,
      { release: "Lot 2019" },
      { release: "Lot 2020" },
      "different",
      "release",
    ],
    ["two soleras", PORT, { name: "Solera 1927" }, { name: "Solera 1950" }, "different", "name"],
    [
      "Ch. and Château",
      RIOJA,
      { producer: "Château Peñasol" },
      { producer: "Ch. Peñasol" },
      "unresolved",
      "producer",
    ],
    [
      "St. and Saint",
      RIOJA,
      { producer: "Domaine Saint Peñasol" },
      { producer: "Dom. St. Peñasol" },
      "unresolved",
      "producer",
    ],
    [
      "St. and Saint in the name",
      RIOJA,
      { name: "Clos Saint Bru" },
      { name: "Clos St. Bru" },
      "unresolved",
      "name",
    ],
    [
      "Ch. and Château of two houses",
      RIOJA,
      { producer: "Château Peñasol" },
      { producer: "Ch. Montesol" },
      "different",
      "producer",
    ],
    ["another colour of port", PORT, {}, { colour: "white" }, "different", "colour"],
  ])("%s", (_, base, a, b, verdict, field) => {
    const [x, y] = [of(base, a), of(base, b)];
    expect(compareIdentities(x, y)).toMatchObject({ verdict, field });
    expect(compareIdentities(y, x)).toMatchObject({ verdict, field });
    // the key a database looks up by says the same as the comparison
    if (x.ok && y.ok)
      expect(identityKey(x.identity) === identityKey(y.identity)).toBe(verdict === "same");
  });

  it.each<[string, string, string, string]>([
    ["the base year on one label only", "Brut\nBase 2018", "Brut", "same"],
    ["the same base year", "Brut\nBase 2018", "Brut base 2018", "same"],
    ["another base year", "Brut\nBase 2018", "Brut\nBase 2019", "unresolved"],
    ["another disgorgement", "Dégorgé en mars 2023", "Dégorgé en mai 2024", "unresolved"],
    ["a base year and a disgorgement", "Base 2018", "Dégorgé en 2023", "same"],
  ])("with both labels: %s", (_, a, b, verdict) => {
    expect(compareIdentities(of(BRUT), of(BRUT), { a, b }).verdict).toBe(verdict);
    expect(compareIdentities(of(BRUT), of(BRUT), { a: b, b: a }).verdict).toBe(verdict);
  });

  it("identities made by other rules are not compared", () => {
    const a = of(RIOJA);
    const b: IdentityResult = {
      ok: true,
      identity: { ...identityOf(a), rules: IDENTITY_RULES + 1 },
    };
    expect(compareIdentities(a, b)).toMatchObject({
      verdict: "unresolved",
      reason: "rules_differ",
    });
  });
});

/**
 * The keys as they are, letter for letter: they are stored, and looked up by. A change of these words comes from a change
 * in the places, in `normalizeText`, in `nameMarks` or in a rule here. It is only right together with a higher
 * IDENTITY_RULES: a wine that is stored under its old key would else be paid for again, or found by another wine.
 */
it.each<[string, ConfirmedWineFacts, Partial<ConfirmedWineFacts>, string]>([
  [
    "accents",
    RIOJA,
    {},
    '[1,"bodegas penasol","gran reserva","ES","rioja","red","red",2019,750,null]',
  ],
  [
    "legal words, and what is said about quality",
    RIOJA,
    {
      producer: "Cascina Ørsted & Figli",
      name: "Vigna Straße",
      countryCode: "IT",
      appellation: "Barolo Riserva D.O.C.G.",
    },
    '[1,"cascina orsted figli","vigna strasse","IT","barolo riserva","red","red",2019,750,null]',
  ],
  [
    "signs, and the colour said with the place",
    RIOJA,
    {
      name: "Auslese ** 2019",
      type: "white",
      countryCode: "AT",
      appellation: "Wachau Weiss",
      volumeMl: 375,
    },
    '[1,"bodegas penasol","auslese **","AT","wachau weiss","white","white",2019,375,null]',
  ],
  [
    "non-vintage, with a release",
    BRUT,
    { name: "Brut Nature N.V.", release: "Édition n° 172", volumeMl: 1500 },
    '[1,"maison fauvrelle","brut nature","FR","champagne","sparkling","white","nv",1500,"edition n 172 °"]',
  ],
  [
    "a legal word that is in the table",
    PORT,
    { name: "Reserva", type: "red", appellation: "Douro DOC", year: 2020, nonVintage: false },
    '[1,"quinta do solnado","reserva","PT","douro","red","red",2020,750,null]',
  ],
])("the key, pinned: %s", (_, base, over, key) => {
  expect(IDENTITY_RULES).toBe(1);
  expect(identityKey(identityOf(of(base, over)))).toBe(key);
});

describe("the label's own text against the identity", () => {
  it.each<[string, ConfirmedWineFacts, Partial<ConfirmedWineFacts>, string, string[]]>([
    ["agrees", RIOJA, {}, "BODEGAS PEÑASOL\nGran Reserva\nRioja\n2019", []],
    ["no text: nothing was compared", RIOJA, {}, "", ["name"]],
    ["a text of signs only", RIOJA, {}, " \n***\n", ["name"]],
    ["a founding year is no vintage", RIOJA, {}, "Bodegas Peñasol\ndesde 1921\nGran Reserva", []],
    ["another year", RIOJA, {}, "Bodegas Peñasol\nGran Reserva\n2016", ["vintage"]],
    ["a year on a non-vintage", BRUT, {}, "Maison Fauvrelle\nBrut\n2012", ["vintage"]],
    [
      "a reserve word the name lacks",
      RIOJA,
      { name: "Tinto" },
      "Peñasol\nTinto\nGran Reserva\n2019",
      ["name"],
    ],
    ["a rosé on a white", BRUT, {}, "Maison Fauvrelle\nBrut Rosé", ["colour"]],
    [
      "the colour the wine has",
      BRUT,
      { colour: "rose", name: "Brut Rosé" },
      "Fauvrelle\nBrut Rosé",
      [],
    ],
    ["another country", RIOJA, {}, "Bodegas Peñasol\nGran Reserva\nProduct of Chile", ["type"]],
    [
      "a release that is printed",
      BRUT,
      { release: "Release 12" },
      "Fauvrelle Brut\nrelease 12",
      [],
    ],
    ["a release that is not", BRUT, { release: "For Aunt Bea" }, "Fauvrelle Brut", ["release"]],
    ["an edition nobody gave", BRUT, {}, "Fauvrelle Brut\nEdición 172", ["release"]],
    ["its number first", BRUT, {}, "Fauvrelle Brut\n172ème Édition", ["release"]],
    [
      "another edition",
      BRUT,
      { release: "Edition 171" },
      "Edition 171\nEdition N° 172",
      ["release"],
    ],
    ["the edition it has", BRUT, { release: "Edition 172" }, "Fauvrelle Brut\nEdition 172", []],
    ["an edition in its name", BRUT, { name: "Brut Édition 172" }, "Brut\nÉdition 172", []],
    ["an edition without a number", BRUT, {}, "Fauvrelle Brut\nEdition Roseline", ["release"]],
    ["a numbered cuvée", BRUT, {}, "Fauvrelle Brut\nCuvée n° 738", ["release"]],
    ["a cuvée of this year", RIOJA, {}, "Gran Reserva\nCuvée 2019", []],
    ["a numbered lot", BRUT, {}, "Fauvrelle Brut\nLot 21", ["release"]],
    ["a lot code", BRUT, {}, "Fauvrelle Brut\nLot 24 01 17", []],
    ["a grape's share is no number of a cuvée", BRUT, {}, "Brut\nCuvée 100% Chardonnay", []],
    ["a print run", RIOJA, {}, "Gran Reserva\nLimited release of 5000 bottles\n2019", []],
    ["a print run, in French", BRUT, {}, "Brut\nÉdition limitée à 3 000 bouteilles", []],
    ["a print run that looks like a year", RIOJA, {}, "Gran Reserva\nOnly 2000 bottles", []],
    ["a release with its print run", BRUT, {}, "Brut\nRelease 12 of 5000 bottles", ["release"]],
    ["a disgorgement", BRUT, {}, "Fauvrelle Brut\nDégorgé en mars 2023", []],
    ["a disgorgement on two lines", BRUT, {}, "Fauvrelle Brut\nDégorgement\n03/2023", []],
    ["a tirage and a base year", BRUT, {}, "Fauvrelle Brut\nBase 2018 - Tirage 2019", []],
    ["a harvest under it", BRUT, {}, "Fauvrelle\nDégorgement\nMillésime 2012", ["vintage"]],
    ["a harvest beside a base", BRUT, {}, "Brut\nBase 2018\n2012", ["vintage"]],
    [
      "a disgorgement beside another harvest",
      BRUT,
      { year: 2014, nonVintage: false },
      "Brut 2015\nDisgorged 2023",
      ["vintage"],
    ],
    ["a base year on a still wine", RIOJA, {}, "Gran Reserva\nBase 2016", ["vintage"]],
    ["a solera's year", PORT, { name: "Solera 1927" }, "Quinta do Solnado\nSolera 1927", []],
  ])("%s", (_, base, over, text, fields) => {
    expect(labelProblems(identityOf(of(base, over)), text, NOW).map((p) => p.field)).toEqual(
      fields,
    );
  });

  const MOSEL: Partial<ConfirmedWineFacts> = {
    type: "white",
    countryCode: "DE",
    appellation: "Mosel",
  };
  it.each<[string, ConfirmedWineFacts, Partial<ConfirmedWineFacts>, string, boolean]>([
    ["Kabinett, trocken", RIOJA, { ...MOSEL, name: "Kabinett" }, "Kabinett\ntrocken", true],
    ["Kabinett trocken", RIOJA, { ...MOSEL, name: "Kabinett trocken" }, "Kabinett trocken", false],
    ["trocken, halbtrocken", RIOJA, { ...MOSEL, name: "Riesling trocken" }, "halbtrocken", true],
    ["feinherb", RIOJA, { ...MOSEL, name: "Riesling" }, "Riesling feinherb", true],
    ["süss", RIOJA, { ...MOSEL, name: "Riesling" }, "Riesling süß", true],
    ["Brut, Demi-Sec", BRUT, {}, "Fauvrelle\nDemi-Sec", true],
    ["Demi-Sec, Brut", BRUT, { name: "Demi-Sec" }, "Fauvrelle\nBrut", true],
    ["Sec, Demi-Sec", BRUT, { name: "Sec" }, "Fauvrelle\nDemi-Sec", true],
    ["Demi-Sec, Sec", BRUT, { name: "Demi-Sec" }, "Fauvrelle\nSec", true],
    ["Demi-Sec on two lines", BRUT, { name: "Demi-Sec" }, "Fauvrelle\nDEMI\nSEC", false],
    ["Brut, Extra Brut", BRUT, {}, "Fauvrelle\nExtra Brut", true],
    ["Brut, Brut Nature", BRUT, {}, "Fauvrelle\nBrut Nature", true],
    ["Extra Brut, Brut", BRUT, { name: "Extra Brut" }, "Fauvrelle\nBrut", true],
    ["a cuvée that is brut", BRUT, { name: "Roseline" }, "Fauvrelle\nRoseline\nBrut", false],
    ["Extra Dry", BRUT, {}, "Fauvrelle\nExtra Dry", true],
    [
      "said with the place",
      RIOJA,
      { type: "white", countryCode: "FR", name: "Clos Bru", appellation: "Vouvray Sec" },
      "Clos Bru\nVouvray Sec",
      false,
    ],
    ["a late harvest", RIOJA, {}, "Gran Reserva\nLate Harvest", true],
    ["Tawny 10, 20", PORT, { name: "Tawny 10" }, "Tawny\n20 Years Old", true],
    ["Tawny 20, 10", PORT, { name: "Tawny 20 Years Old" }, "Tawny\n10-year-old", true],
    ["Tawny 10, ten", PORT, { name: "Tawny 10" }, "Tawny\nTen Years Old", false],
    ["Tawny, 10 anos", PORT, {}, "Tawny\n10 Anos", true],
    ["a Colheita", PORT, {}, "Tawny\nColheita", true],
    ["an LBV in full", PORT, { name: "LBV" }, "Late Bottled Vintage", false],
    ["an LBV nobody named", PORT, { name: "Quinta Port" }, "LBV", true],
    ["old vines", RIOJA, {}, "Gran Reserva\nfrom vines 40 years old", false],
    ["colheita for harvest", RIOJA, {}, "Gran Reserva\nColheita 2019", false],
  ])("sweetness and age: %s", (_, base, over, text, more) => {
    expect(labelProblems(identityOf(of(base, over)), text, NOW)).toEqual(
      more ? [{ field: "name", reason: "label_says_more" }] : [],
    );
  });

  // the label and the comparison read one list
  it.each([...STYLE_TERMS.keys()])("no other wine by its name alone: %s", (term) => {
    const base = term.startsWith("extra") || term.startsWith("brut") ? BRUT : PORT;
    const plain = of(base, { name: "Alba" });
    expect(compareIdentities(plain, of(base, { name: `Alba ${term}` })).verdict).toBe("different");
    expect(labelProblems(identityOf(plain), `Alba ${term}`, NOW)).toHaveLength(1);
  });
});
