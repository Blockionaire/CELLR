import { describe, expect, it } from "vitest";
import { AddBottlesSchema, FUTURE_VINTAGE, latestVintage, WINE_COUNTRIES } from "./cellar"; // first, as in the index: it and grapes.ts need each other
import { checkFields, vintageCheck, type CheckedFields } from "./field-checks";
import { grapeNamed, likelyGrape } from "./grapes";
import { notAMaker } from "./maker-name";
import { APPELLATION_RULES, REGION_RULES } from "./pairing-engine/knowledge/index";
import { suggestWine, type LabelFacts } from "./scan";
import { APPELLATION_KINDS, kindOfAppellation, typeHint } from "./wine-type-hint";

const NOW = new Date("2026-12-29T12:00:00Z");
const wine = (over: Partial<CheckedFields> = {}): CheckedFields => ({
  producer: "Domaine Weinbach",
  name: "Cuvée Théo",
  type: "white",
  countryCode: "FR",
  region: "Alsace",
  appellation: "Alsace",
  grapes: "Riesling",
  year: 2020,
  ...over,
});
const kinds = (over: Partial<CheckedFields>) =>
  checkFields(wine(over), NOW).map((c) => `${c.field}:${c.kind}:${c.level}`);
const facts = (over: Partial<LabelFacts> = {}): LabelFacts => ({
  producer: null,
  name: null,
  year: null,
  nonVintage: false,
  type: null,
  countryCode: null,
  region: null,
  appellation: null,
  grapes: [],
  abv: null,
  volumeMl: null,
  confidence: { producer: "high", name: "high", year: "high" },
  ...over,
});

describe("a producer that is no producer's name", () => {
  it("is asked about when it is exactly a grape, a place or a kind of wine", () => {
    expect(notAMaker("GEWURZTRAMINER")).toBe("grape");
    expect(notAMaker("Cabernet Sauvignon, Merlot")).toBe("grape");
    expect(notAMaker("Chablis")).toBe("place");
    expect(notAMaker("Vin Rouge")).toBe("type");
  });

  it("is left alone when a name only has such a word in it, or is both", () => {
    for (const name of [
      "Château Margaux",
      "Domaine de Chablis",
      "Riesling & Co",
      "La Rioja Alta",
      "Château Grillet",
      "Antinori",
      "Cave de Tain",
      "",
    ])
      expect(notAMaker(name), name).toBeNull();
    expect(notAMaker(null)).toBeNull();
  });

  it("goes with one tap to where it belongs, when nothing stands there yet", () => {
    const [grape] = checkFields(wine({ producer: "Gewurztraminer", grapes: "" }), NOW);
    expect(grape).toMatchObject({
      field: "producer",
      level: "check",
      what: "grape",
      fix: { producer: "", grapes: "Gewurztraminer" },
    });
    const [other] = checkFields(wine({ producer: "Gewurztraminer" }), NOW);
    expect(other!.fix).toEqual({ producer: "" });
  });
});

describe("a label with one big word", () => {
  // the real case, in words: "ALSACE" and "APPELLATION ALSACE CONTRÔLÉE" around a large "GEWURZTRAMINER", no maker read
  const alsace = facts({
    producer: "Gewurztraminer",
    name: "Gewurztraminer",
    region: "Alsace",
    appellation: "Alsace",
    countryCode: "FR",
  });

  it("starts without a producer, with the grape filled in and marked as worked out", () => {
    const start = suggestWine(alsace);
    expect(start).toMatchObject({
      producer: "",
      name: "Gewurztraminer",
      grapes: ["Gewurztraminer"],
      producerDoubt: { value: "Gewurztraminer", what: "grape" },
    });
    expect(start.derived).toContain("grapes");
    expect(typeHint(alsace)?.type).toBe("white");
  });

  it("keeps the word as the wine's name when it was read as the producer only", () => {
    expect(suggestWine({ ...alsace, name: null })).toMatchObject({
      producer: "",
      name: "Gewurztraminer",
      grapes: ["Gewurztraminer"],
    });
  });

  it("never lets a grape or a place stand in for a producer that was not read", () => {
    // and says why it is empty
    expect(suggestWine({ ...alsace, producer: null })).toMatchObject({
      producer: "",
      producerDoubt: { value: "Gewurztraminer", what: "grape" },
    });
    expect(suggestWine(facts({ name: "Tignanello" })).producerDoubt).toBeNull();
    expect(suggestWine(facts({ name: "Chablis" })).producer).toBe("");
    // nor any other name: the producer is asked for (owner, 29 December 2026)
    expect(suggestWine(facts({ name: "Tignanello" }))).toMatchObject({
      producer: "",
      name: "Tignanello",
    });
  });

  it("keeps a place that was read as the producer, and asks at the field", () => {
    const start = suggestWine(facts({ producer: "Margaux", name: "Réserve" }));
    expect(start).toMatchObject({ producer: "Margaux", producerDoubt: null });
    expect(kinds({ producer: "Margaux" })).toEqual(["producer:notAMaker:check"]);
  });

  it("does not take a name that is a place too for a grape, and leaves the printed grapes alone", () => {
    expect(suggestWine(facts({ producer: "Avignonesi", name: "Montepulciano" })).grapes).toEqual(
      [],
    );
    expect(
      suggestWine(facts({ producer: "Trimbach", name: "Riesling", grapes: ["Pinot Gris"] })),
    ).toMatchObject({ grapes: ["Pinot Gris"], derived: [] });
  });
});

describe("the kind beside the appellation and the grape", () => {
  it("asks where the appellation or the grape leaves one kind", () => {
    const [red] = checkFields(
      wine({
        type: "white",
        countryCode: "IT",
        region: "Piedmont",
        appellation: "Barolo",
        grapes: "",
      }),
      NOW,
    );
    expect(red).toMatchObject({
      field: "type",
      from: "appellation",
      use: "red",
      fix: { type: "red" },
    });
    expect(kinds({ type: "red", region: "", appellation: "", grapes: "Riesling" })).toEqual([
      "type:type:check",
    ]);
  });

  it("says nothing of what exists: a sparkling Barbera, a rosé Champagne, a white from red grapes", () => {
    const barbera = { countryCode: "IT", region: "Piedmont", appellation: "Barbera d'Asti" };
    expect(kinds({ ...barbera, type: "sparkling", grapes: "Barbera" })).toEqual([]);
    const champagne = { region: "Champagne", appellation: "Champagne", grapes: "Pinot Noir" };
    expect(kinds({ ...champagne, type: "rose" })).toEqual([]);
    expect(kinds({ region: "", appellation: "", grapes: "Pinot Noir" })).toEqual([]);
  });

  it("does not judge a name by another country's rules", () => {
    // an aged still red in Greece, a sparkling wine in Spain
    const cava = { name: null, region: null, appellation: "Cava" };
    expect(kindOfAppellation({ ...cava, countryCode: "GR" })).toBeNull();
    expect(kindOfAppellation({ ...cava, countryCode: "ES" })).toBe("sparkling");
    const cadillac = { name: null, countryCode: "FR", appellation: "Cadillac" };
    expect(kindOfAppellation({ ...cadillac, region: "Côtes de Bordeaux" })).toBeNull();
    expect(kindOfAppellation({ ...cadillac, region: "Bordeaux" })).not.toBeNull();
  });

  it("knows the country of every appellation it has a kind for", () => {
    // else a wine with its country filled in would lose the kind its appellation settles
    const lost = [...APPELLATION_KINDS.keys()].filter(
      (appellation) =>
        !WINE_COUNTRIES.some((countryCode) =>
          kindOfAppellation({ name: null, region: null, appellation, countryCode }),
        ),
    );
    expect(lost).toEqual([]);
  });
});

describe("places, grapes and the vintage", () => {
  it("puts the country right with one tap", () => {
    expect(checkFields(wine({ countryCode: "IT" }), NOW)).toMatchObject([
      { field: "countryCode", level: "check", fix: { countryCode: "FR" } },
    ]);
  });

  it("offers the grape that was meant, and is silent about one it does not know", () => {
    expect(checkFields(wine({ grapes: "Reisling, Pinot Gris" }), NOW)).toMatchObject([
      { written: "Reisling", use: "Riesling", fix: { grapes: "Riesling, Pinot Gris" } },
    ]);
    expect(likelyGrape("Tempranilo")).toBe("Tempranillo");
    expect(likelyGrape("Gewurtztraminer")).toBe("Gewürztraminer");
    expect(likelyGrape("Pinot Noire")).toBe("Pinot Noir");
    for (const other of ["Cabernet", "Pinot", "Merlin", "Mavro", "Debit", "Merlot"])
      expect(likelyGrape(other), other).toBeNull();
    expect(kinds({ grapes: "Pugnitello" })).toEqual([]);
  });

  it("leaves a real grape alone that looks like another one", () => {
    for (const other of [
      "Cabernet Blanc",
      "Cabernet Noir",
      "Cabernet Cortis",
      "Merlot Blanc",
      "Sauvignon Gris",
      "Sauvignon Rouge",
      "Pinot Rouge",
      "Muscat Bleu",
      "Nero Buono",
      "Greco Nero",
      "Verdello",
      "Verdeca",
      "Albarín",
      "Albarín Blanco",
      "Pedro Giménez",
      "Torrontel",
      "Vespaiola",
    ])
      expect(likelyGrape(other), other).toBeNull();
  });

  it("refuses only a vintage that is still to come, wherever the person is", () => {
    expect(latestVintage(new Date("2026-12-31T09:59:00Z"))).toBe(2026);
    expect(latestVintage(new Date("2026-12-31T10:00:00Z"))).toBe(2027); // the new year on Kiritimati
    expect(vintageCheck(2027, NOW)).toMatchObject({ kind: "future", level: "impossible" });
    expect(vintageCheck(1865, NOW)).toMatchObject({ kind: "old", level: "check" });
    for (const year of [2026, 1900, null, undefined]) expect(vintageCheck(year, NOW)).toBeNull();
    const add = { wineId: "7d9f7a52-3c1e-4a51-9f0a-0d8e2b1c4f00", quantity: 1 };
    const said = AddBottlesSchema.safeParse({ ...add, year: latestVintage() + 1 });
    expect(said.error?.issues[0]?.message).toBe(FUTURE_VINTAGE);
    expect(AddBottlesSchema.safeParse({ ...add, year: latestVintage() }).success).toBe(true);
  });
});

describe("ordinary wines", () => {
  it(
    "are not asked about: every appellation and region of the reference table, with its own kinds and grapes",
    { timeout: 60_000 },
    () => {
      const asked: string[] = [];
      let seen = 0;
      for (const rule of [...APPELLATION_RULES, ...REGION_RULES]) {
        if (!rule.country) continue;
        const grapes = rule.keys.filter((key) => grapeNamed(key)).join(", ");
        for (const name of rule.names)
          for (const field of rule.kind === "region" ? ["region"] : ["appellation", "region"]) {
            seen++;
            const ordinary = wine({
              type: rule.type ?? "red",
              countryCode: rule.country,
              region: "",
              appellation: "",
              grapes,
              [field]: name,
            });
            for (const c of checkFields(ordinary, NOW))
              asked.push(`${field} ${name} ${ordinary.type} [${grapes}]: ${c.kind}`);
          }
      }
      expect(seen).toBeGreaterThan(1000);
      expect(asked).toEqual([]);
    },
  );
});
