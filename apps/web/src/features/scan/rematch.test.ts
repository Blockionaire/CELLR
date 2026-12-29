import { describe, expect, it } from "vitest";
import {
  matchLabel,
  type LabelFacts,
  type RecordSuggestion,
  type ScanResult,
  type WineSummary,
} from "@cellr/domain";
import { rematchScan } from "./rematch";

// Fictitious wines: the rules are under test, not a brand.
const facts = (over: Partial<LabelFacts> = {}): LabelFacts => ({
  producer: "Bodegas Ficticias",
  name: "Viña Lejana",
  year: 2019,
  nonVintage: false,
  type: "red",
  countryCode: "ES",
  region: null,
  appellation: null,
  grapes: [],
  abv: null,
  volumeMl: null,
  confidence: { producer: "high", name: "high", year: "high" },
  ...over,
});
const wine = (id: string, over: Partial<WineSummary> = {}): WineSummary => ({
  id,
  producer: "Bodegas Ficticias",
  name: "Viña Lejana",
  type: "red",
  countryCode: "ES",
  region: null,
  ...over,
});
const record = {
  hit: {
    kind: "record",
    wineId: null,
    recordId: "00000000-0000-4000-8000-000000000001",
    producer: "Bodegas Ficticias",
    name: "Viña Lejana",
    matchedAlias: null,
    type: "red",
    countryCode: "ES",
    region: null,
    source: "provider",
    verified: false,
    match: "exact",
    bottles: 0,
    provider: {
      id: "fixture",
      name: "Fixture Source",
      license: "CC BY 4.0",
      licenseUrl: null,
      attribution: null,
      scope: "public",
      modified: false,
    },
    vintages: [],
  },
  relation: "same",
  reasons: ["same_name"],
  vintageListed: null,
} satisfies RecordSuggestion;
const result = (over: Partial<ScanResult> = {}): ScanResult => ({
  image: { id: "img", url: null, width: 100, height: 100 } as unknown as ScanResult["image"],
  outcome: "new",
  facts: facts(),
  matches: [],
  reason: null,
  labelCorners: null,
  ...over,
});

describe("rematchScan: a batch photo matched again against the wines as they are now", () => {
  it("keeps the server's near-twin rule: the white label of the household's red is offered, never found", () => {
    const own = wine("own-red");
    const read = facts({ type: "white" });
    // the plain score alone would call it found (the reason the safe rule exists)
    expect(matchLabel(read, [own]).outcome).toBe("found");
    const again = rematchScan(result({ facts: read }), [own]);
    expect(again.outcome).toBe("choose");
    expect(again.matches.map((m) => m.wine.id)).toEqual(["own-red"]);
  });

  it("a wine made from an earlier photo of the batch is found (and the source's record is no longer offered)", () => {
    const r = result({
      textRecord: true,
      facts: facts({ type: null, countryCode: null }),
      resolution: { status: "not_found", reasons: {}, records: [record] },
    });
    const again = rematchScan(r, [wine("made-from-record")]);
    expect(again.outcome).toBe("found");
    expect(again.matches[0]?.wine.id).toBe("made-from-record");
    expect(again.resolution).toBeUndefined();
  });

  it("a record proposal and the household's wine of another colour (same producer and name): a choice, never found", () => {
    const r = result({
      textRecord: true,
      facts: facts({ type: null, countryCode: null }),
      resolution: { status: "not_found", reasons: {}, records: [record] },
    });
    const again = rematchScan(r, [wine("own-white", { type: "white" })]);
    expect(again.outcome).toBe("choose");
    expect(again.matches.map((m) => m.wine.id)).toEqual(["own-white"]);
    expect(again.resolution).toEqual({ status: "ambiguous", reasons: {}, records: [record] });
    // the record's colour and country were used to compare only: what was read stays unread
    expect(again.facts?.type).toBeNull();
    expect(again.facts?.countryCode).toBeNull();
  });

  it("an own wine of another colour, a letter apart, makes it a choice; the record stays offered beside it", () => {
    const r = result({ resolution: { status: "not_found", reasons: {}, records: [record] } });
    const again = rematchScan(r, [wine("slipped", { name: "Viña Lejona", type: "white" })]);
    expect(again.outcome).toBe("choose");
    expect(again.resolution).toEqual({ status: "ambiguous", reasons: {}, records: [record] });
  });

  it("another wine of the same producer, or the same name of another, is not offered", () => {
    const r = result({ resolution: { status: "not_found", reasons: {}, records: [record] } });
    const reserve = wine("reserve", { name: "Viña Lejana Reserva" });
    const elsewhere = wine("elsewhere", { producer: "Weingut Anders" });
    expect(rematchScan(r, [reserve, elsewhere])).toBe(r);
    const read = result();
    expect(rematchScan(read, [reserve, elsewhere])).toMatchObject({ outcome: "new", matches: [] });
  });

  it("nothing new in the household: the server's answer is kept as it was", () => {
    const r = result({ resolution: { status: "not_found", reasons: {}, records: [record] } });
    expect(rematchScan(r, [wine("other", { producer: "Weingut Anders", name: "Riesling" })])).toBe(
      r,
    );
  });

  it("a remembered or label-text answer, an unread photo or no list: untouched", () => {
    const own = [wine("own-red")];
    for (const r of [
      result({ remembered: true, facts: facts({ type: "white" }) }),
      result({ fromText: true, facts: facts({ type: "white" }) }),
      result({ outcome: "unread", facts: null }),
    ])
      expect(rematchScan(r, own)).toBe(r);
    const r = result();
    expect(rematchScan(r, undefined)).toBe(r);
  });
});
