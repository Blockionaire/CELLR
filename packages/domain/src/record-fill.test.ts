import { describe, expect, it } from "vitest";
import type { CatalogSearchHit } from "./catalog-search";
import { fillFromRecord, recordDifferences } from "./record-fill";
import { suggestWine, type LabelFacts } from "./scan";
import type { DraftFields } from "./scan-provenance";

const hit = (over: Partial<CatalogSearchHit> = {}): CatalogSearchHit => ({
  kind: "record",
  wineId: null,
  recordId: "11111111-1111-4111-8111-111111111111",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  matchedAlias: null,
  type: "red",
  countryCode: "FR",
  region: "Bordeaux",
  source: "provider",
  verified: false,
  match: "prefix",
  bottles: 0,
  provider: null,
  vintages: [2017],
  ...over,
});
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
/** The fields as the review starts them from what was read. */
const started = (read: LabelFacts): DraftFields => {
  const s = suggestWine(read);
  return {
    producer: s.producer,
    name: s.name,
    type: s.type,
    countryCode: s.countryCode ?? "",
    region: s.region ?? "",
    appellation: s.appellation ?? "",
    grapes: s.grapes.join(", "),
  };
};
const used = (read: LabelFacts, record = hit()) => {
  const start = started(read);
  return fillFromRecord(start, start, read, record);
};

describe("using a record", () => {
  it("fills in what the label did not say", () => {
    expect(used(facts({ producer: "Domaine Fictif", name: "Cuvée Exemple" }))).toMatchObject({
      type: "red",
      countryCode: "FR",
      region: "Bordeaux",
    });
  });

  it("never overwrites what the label did say", () => {
    const read = facts({
      producer: "Dom. Fictif",
      name: "Cuvée Exemplaire",
      type: "white",
      countryCode: "IT",
      region: "Toscana",
    });
    expect(used(read)).toEqual(started(read));
  });

  it("takes the place of a stand-in: the only name on the label is not a producer that was read", () => {
    const read = facts({ name: "Cuvée Exemple" });
    expect(started(read).producer).toBe("Cuvée Exemple");
    expect(used(read)).toMatchObject({ producer: "Domaine Fictif", name: "Cuvée Exemple" });
    const place = facts({ producer: "Domaine Fictif", appellation: "Fictif-Contrôlée" });
    expect(started(place)).toMatchObject({ name: "Fictif-Contrôlée", region: "Fictif-Contrôlée" });
    expect(used(place)).toMatchObject({
      name: "Cuvée Exemple",
      region: "Fictif-Contrôlée",
      appellation: "Fictif-Contrôlée",
    });
  });

  it.each(["Champagne", "Rioja"])("leaves %s, an appellation that is the region too", (place) => {
    const read = facts({ producer: "Domaine Fictif", name: "Cuvée Exemple", appellation: place });
    expect(started(read).region).toBe(place);
    expect(used(read, hit({ region: "Somewhere" })).region).toBe(place);
  });

  it("leaves a region that was worked out from the appellation, and what the person typed", () => {
    const read = facts({ producer: "Domaine Fictif", appellation: "Pauillac" });
    const start = started(read);
    expect(start.region).toBe("Bordeaux");
    expect(used(read, hit({ region: "Médoc" })).region).toBe("Bordeaux");
    expect(fillFromRecord({ ...start, name: "Typed" }, start, read, hit()).name).toBe("Typed");
  });

  it("takes no country CELLR does not list, and nothing where the record is silent", () => {
    const read = facts({ producer: "Domaine Fictif", name: "Cuvée Exemple" });
    expect(used(read, hit({ countryCode: "XX", region: null, type: null }))).toEqual(started(read));
  });
});

describe("where the fields and the record differ", () => {
  const fields: DraftFields = {
    producer: "Domaine Fictif",
    name: "Cuvée Exemple",
    type: "red",
    countryCode: "FR",
    region: "Bordeaux",
  };

  it("nothing for the same wine, another spelling, or a part of the same region", () => {
    expect(recordDifferences(fields, hit())).toEqual([]);
    expect(
      recordDifferences(
        {
          ...fields,
          producer: "FICTIF",
          name: "Cuvee Exemple du Domaine Fictif",
          region: "Pauillac",
        },
        hit(),
      ),
    ).toEqual([]);
  });

  it("each field that says something else, with what the record says", () => {
    expect(
      recordDifferences(
        { producer: "Autre", name: "Réserve", type: "white", countryCode: "IT", region: "Toscana" },
        hit(),
      ),
    ).toEqual([
      { field: "producer", value: "Domaine Fictif" },
      { field: "name", value: "Cuvée Exemple" },
      { field: "type", value: "red" },
      { field: "countryCode", value: "FR" },
      { field: "region", value: "Bordeaux" },
    ]);
  });

  it("nothing about an empty field, or a region that is not known", () => {
    expect(
      recordDifferences({ ...fields, name: "", type: null, region: "Somewhere" }, hit()),
    ).toEqual([]);
  });
});
