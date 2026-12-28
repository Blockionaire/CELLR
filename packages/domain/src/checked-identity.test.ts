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
  });

  it("a lot code is no release", () => {
    expect(identityOf(of(BRUT, { release: "L 240117" })).release).toBeNull();
    expect(identityOf(of(BRUT, { release: "Lot 21" })).release).toBe("Lot 21");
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
    ["another colour of port", PORT, {}, { colour: "white" }, "different", "colour"],
  ])("%s", (_, base, a, b, verdict, field) => {
    const [x, y] = [of(base, a), of(base, b)];
    expect(compareIdentities(x, y)).toMatchObject({ verdict, field });
    expect(compareIdentities(y, x)).toMatchObject({ verdict, field });
    // the key a database looks up by says the same as the comparison
    if (x.ok && y.ok)
      expect(identityKey(x.identity) === identityKey(y.identity)).toBe(verdict === "same");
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

describe("the label's own text against the identity", () => {
  it.each<[string, ConfirmedWineFacts, Partial<ConfirmedWineFacts>, string, string[]]>([
    ["agrees", RIOJA, {}, "BODEGAS PEÑASOL\nGran Reserva\nRioja\n2019", []],
    ["no text says nothing", RIOJA, {}, "", []],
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
  ])("%s", (_, base, over, text, fields) => {
    expect(labelProblems(identityOf(of(base, over)), text, NOW).map((p) => p.field)).toEqual(
      fields,
    );
  });
});
