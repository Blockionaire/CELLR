import { describe, expect, it } from "vitest";
import type { WineSummary } from "./cellar";
import type { CatalogSearchHit } from "./catalog-search";
import type { LabelTextCandidate } from "./label-text";
import { recognizeRecordText } from "./record-text";

// Fictitious producers and wines: the rules, not any real brand, are under test.
const NOW = new Date("2026-12-04T00:00:00Z");
let n = 0;
const rec = (
  producer: string,
  name: string,
  over: Partial<CatalogSearchHit> = {},
): CatalogSearchHit => ({
  kind: "record",
  wineId: null,
  recordId: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  producer,
  name,
  matchedAlias: null,
  type: "red",
  countryCode: "ES",
  region: "Rioja",
  source: "provider",
  verified: false,
  match: "exact",
  bottles: 0,
  provider: {
    id: "fixture",
    name: "Fixture Source",
    license: "CC BY 4.0",
    licenseUrl: null,
    attribution: "Fixture Source dataset",
    scope: "public",
    modified: false,
  },
  vintages: [2018, 2019],
  ...over,
});
const own = (producer: string, name: string, over: Partial<WineSummary> = {}): WineSummary => ({
  id: `own-${producer}-${name}`,
  producer,
  name,
  type: "red",
  countryCode: "ES",
  region: null,
  ...over,
});
const none = { candidates: [] as LabelTextCandidate[], own: [] as WineSummary[] };
const run = (
  text: string,
  records: CatalogSearchHit[],
  cellar: { candidates?: LabelTextCandidate[]; own?: WineSummary[] } = {},
) => recognizeRecordText(text, records, { ...none, ...cellar }, NOW);

const CRIANZA = rec("Bodegas Ficticias", "Viña Lejana Crianza");
const LABEL = "BODEGAS FICTICIAS\nViña Lejana Crianza\n2019\nRioja\n75 cl 13,5% vol";

describe("recognizeRecordText: a label that names exactly one record", () => {
  it("proposes the record, as a suggestion of relation `same`, with the printed year", () => {
    const r = run(LABEL, [CRIANZA]);
    expect(r.kind).toBe("match");
    if (r.kind !== "match") return;
    expect(r.suggestion.hit.recordId).toBe(CRIANZA.recordId);
    expect(r.suggestion.relation).toBe("same");
    expect(r.suggestion.reasons).toContain("vintage_listed");
    expect(r.facts).toMatchObject({
      producer: "Bodegas Ficticias",
      name: "Viña Lejana Crianza",
      year: 2019,
      nonVintage: false,
      confidence: { producer: "high", name: "high", year: "medium" },
    });
  });

  it("never claims colour, country or region as read: those come from the record only when the person uses it", () => {
    const r = run(LABEL, [CRIANZA]);
    expect(r.kind === "match" && [r.facts.type, r.facts.countryCode, r.facts.region]).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("no year printed: the year stays unknown (low), never non-vintage and never one of the record's vintages", () => {
    const r = run("BODEGAS FICTICIAS\nViña Lejana Crianza\nRioja", [CRIANZA]);
    expect(r.kind === "match" && r.facts).toMatchObject({
      year: null,
      nonVintage: false,
      confidence: { year: "low" },
    });
  });

  it("two different years printed: no year rather than a guess", () => {
    const r = run(`${LABEL}\n2018`, [CRIANZA]);
    expect(r.kind === "match" && r.facts.year).toBeNull();
  });

  it("a founding year is not the vintage", () => {
    const r = run("BODEGAS FICTICIAS\nsince 1902\nViña Lejana Crianza", [CRIANZA]);
    expect(r.kind === "match" && r.facts.year).toBeNull();
  });
});

describe("recognizeRecordText: every doubt goes to the vision model", () => {
  it("no text, or the lookup cut off at its bound", () => {
    expect(run("", [CRIANZA])).toEqual({ kind: "none", reason: "no-text" });
    const many = Array.from({ length: 40 }, (_, i) => rec("Bodegas Ficticias", `Wine ${i}`));
    expect(run(LABEL, many)).toEqual({ kind: "none", reason: "too-many" });
  });

  it("any CELLR wine of a printed producer or name: CELLR comes first (model + resolver)", () => {
    const candidate: LabelTextCandidate = {
      wine: own("Bodegas Ficticias", "Viña Lejana Reserva"),
      linkedTo: null,
    };
    expect(run(LABEL, [CRIANZA], { candidates: [candidate] })).toEqual({
      kind: "none",
      reason: "cellar-wine",
    });
  });

  it("the household's own wine that is merely similar (a spelling) blocks it", () => {
    expect(run(LABEL, [CRIANZA], { own: [own("Bodega Ficticia", "Vina Lejana Crianza")] })).toEqual(
      { kind: "none", reason: "own-wine" },
    );
  });

  it("an unrelated own wine does not", () => {
    expect(run(LABEL, [CRIANZA], { own: [own("Weingut Anders", "Riesling Trocken")] }).kind).toBe(
      "match",
    );
  });

  it("the producer alone is not enough: the record's name must be printed on its own line", () => {
    expect(run("BODEGAS FICTICIAS\nRioja 2019", [CRIANZA])).toEqual({
      kind: "none",
      reason: "no-match",
    });
  });

  it("a near twin: the reserve label never proposes the plain wine, nor the other way round", () => {
    const reserva = rec("Bodegas Ficticias", "Viña Lejana Crianza Reserva");
    // the label of the reserve: the plain record's name is not alone on its line
    const r = run("BODEGAS FICTICIAS\nViña Lejana Crianza Reserva\n2017", [CRIANZA, reserva]);
    expect(r.kind === "match" && r.suggestion.hit.recordId).toBe(reserva.recordId);
    // the plain record alone, with a qualifier elsewhere on the label: not sure
    expect(run(`${LABEL}\nGran Reserva`, [CRIANZA])).toEqual({
      kind: "none",
      reason: "qualifier",
    });
  });

  it("two records both printed in full (red and white of one name, or two sources): ambiguous", () => {
    const white = rec("Bodegas Ficticias", "Viña Lejana Crianza", { type: "white" });
    expect(run(LABEL, [CRIANZA, white])).toEqual({ kind: "none", reason: "ambiguous" });
    const other = rec("Bodegas Ficticias", "Viña Lejana Crianza", {
      provider: { ...CRIANZA.provider!, id: "other" },
    });
    expect(run(LABEL, [CRIANZA, other])).toEqual({ kind: "none", reason: "ambiguous" });
  });

  it("a colour or country word on the label that the record contradicts", () => {
    expect(run(`${LABEL}\nBlanco`, [CRIANZA])).toEqual({ kind: "none", reason: "contradiction" });
    expect(run(`${LABEL}\nProduct of Chile`, [CRIANZA])).toEqual({
      kind: "none",
      reason: "contradiction",
    });
  });

  it("a Spanish bottling word (roble, joven, dulce) or a country in Spanish: never the plain record", () => {
    for (const word of ["Roble", "Joven", "Dulce"])
      expect(run(`${LABEL}\n${word}`, [CRIANZA])).toEqual({ kind: "none", reason: "qualifier" });
    expect(run(`${LABEL}\nVino de Francia`, [CRIANZA])).toEqual({
      kind: "none",
      reason: "contradiction",
    });
  });

  it("a record whose colour the source does not give cannot be checked: the model reads", () => {
    expect(run(LABEL, [rec("Bodegas Ficticias", "Viña Lejana Crianza", { type: null })])).toEqual({
      kind: "none",
      reason: "incomplete",
    });
  });

  it("a name that says nothing beyond the producer is not enough", () => {
    const estate = rec("Castillo Ficticio", "Castillo Ficticio");
    expect(run("CASTILLO FICTICIO\n2018", [estate])).toEqual({ kind: "none", reason: "no-match" });
  });

  it("fail closed: a record that is not of a public source, has no id or no provider is never proposed", () => {
    for (const bad of [
      rec("Bodegas Ficticias", "Viña Lejana Crianza", { provider: null }),
      rec("Bodegas Ficticias", "Viña Lejana Crianza", { recordId: null }),
      rec("Bodegas Ficticias", "Viña Lejana Crianza", {
        provider: { ...CRIANZA.provider!, scope: "pilot" as "public" },
      }),
      { ...CRIANZA, kind: "wine" as const },
    ])
      expect(run(LABEL, [bad])).toEqual({ kind: "none", reason: "no-match" });
  });
});
