import type { RecordSuggestion, ScanResult, WineSummary } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  conflictsOf,
  EMPTY_FIELDS,
  existingOrigins,
  fieldsProblem,
  groupedSources,
  nearlyOwn,
  newWineOf,
  newWineOrigins,
  recordOf,
  recordsOf,
  reviewOf,
  vintageSource,
  whyOf,
  withoutRecord,
  withRecord,
} from "./review";

const WINE: WineSummary = {
  id: "wine-fictif",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
};
const OTHER: WineSummary = { ...WINE, id: "wine-other", name: "Cuvée Autre" };

const facts = (overrides: Record<string, unknown> = {}) =>
  ({
    producer: "Domaine Fictif",
    name: "Cuvée Exemple",
    year: 2019,
    nonVintage: false,
    type: "red",
    countryCode: "FR",
    region: "Bourgogne",
    appellation: null,
    grapes: [],
    abv: null,
    volumeMl: null,
    confidence: { producer: "high", name: "high", year: "high" },
    ...overrides,
  }) as ScanResult["facts"];

const result = (overrides: Partial<ScanResult> = {}): ScanResult => ({
  image: { id: "image-1", blurColor: null, width: 1600, height: 1200 },
  outcome: "new",
  facts: facts(),
  matches: [],
  reason: null,
  labelCorners: null,
  ...overrides,
});

const SUGGESTION: RecordSuggestion = {
  hit: {
    kind: "record",
    wineId: null,
    recordId: "11111111-1111-4111-8111-111111111111",
    producer: "Domaine Fictif",
    name: "Cuvée Exemple",
    matchedAlias: null,
    type: "red",
    countryCode: "FR",
    region: "Bourgogne",
    source: "provider",
    verified: false,
    match: "prefix",
    bottles: 0,
    provider: {
      id: "src",
      name: "A source",
      license: "CC0-1.0",
      licenseUrl: null,
      attribution: "credit",
      scope: "public",
      modified: true,
    },
    vintages: [2017],
  },
  relation: "same",
  reasons: ["same_name"],
  vintageListed: false,
};
const RECORD = SUGGESTION.hit;
const withRecords = (over: Partial<ScanResult> = {}, records = [SUGGESTION]) =>
  result({
    resolution: { reasons: {}, records } as unknown as NonNullable<ScanResult["resolution"]>,
    ...over,
  });

describe("an external source's records", () => {
  it("are offered with a new wine, never with a wine that was found or a label that was not read", () => {
    expect(recordsOf(withRecords())).toEqual([SUGGESTION]);
    expect(recordsOf(withRecords({ outcome: "choose" }))).toEqual([SUGGESTION]);
    expect(recordsOf(withRecords({ outcome: "found" }))).toEqual([]);
    expect(recordsOf(withRecords({ outcome: "unread" }))).toEqual([]);
  });

  it("are not there from an older server, and never without a source to credit", () => {
    expect(recordsOf(result())).toEqual([]);
    expect(
      recordsOf(
        result({ resolution: { reasons: {} } as unknown as NonNullable<ScanResult["resolution"]> }),
      ),
    ).toEqual([]);
    const nobodys = { ...SUGGESTION, hit: { ...RECORD, provider: null } };
    expect(recordsOf(withRecords({}, [nobodys]))).toEqual([]);
    expect(recordOf(withRecords(), "another")).toBeNull();
    expect(recordOf(withRecords(), null)).toBeNull();
  });

  it("change nothing until one is used: then only what the label left out, marked as the source's", () => {
    const scan = withRecords({ facts: facts({ type: null, countryCode: null, region: null }) });
    const review = reviewOf(scan);
    expect(review.status).toBe("new");
    expect(review.start).toMatchObject({ type: null, countryCode: "", region: "" });
    const fields = withRecord(review, scan, review.start, RECORD);
    expect(fields).toMatchObject({ type: "red", countryCode: "FR", region: "Bourgogne" });
    const origins = newWineOrigins(review, fields, RECORD);
    expect(origins).toMatchObject({
      producer: { source: "label" },
      name: { source: "label" },
      type: { source: "record" },
      countryCode: { source: "record" },
      region: { source: "record" },
    });
    expect(newWineOf(fields, RECORD.recordId)).toMatchObject({ sourceRecordId: RECORD.recordId });
    expect(newWineOf(fields)).not.toHaveProperty("sourceRecordId");
    // and back: what was typed since stays
    expect(withoutRecord(review, { ...fields, region: "Typed" }, RECORD)).toEqual({
      ...review.start,
      region: "Typed",
    });
  });
});

describe("what the review says first", () => {
  it("found, and the label agrees: the wine is chosen", () => {
    const review = reviewOf(result({ outcome: "found", matches: [{ wine: WINE, score: 0.97 }] }));
    expect(review).toMatchObject({ status: "found", match: WINE, reliable: true, offered: [] });
    expect(review.startsNew).toBe(false);
  });

  it("found, but the label names another cuvée: offered to tap, never chosen", () => {
    const review = reviewOf(
      result({
        outcome: "found",
        facts: facts({ name: "Cuvée Autre" }),
        matches: [{ wine: WINE, score: 0.8 }],
      }),
    );
    expect(review).toMatchObject({ status: "check", reliable: false, offered: [WINE] });
    expect(review.startsNew).toBe(false);
  });

  it("several candidates: the person picks", () => {
    const review = reviewOf(
      result({
        outcome: "choose",
        matches: [
          { wine: WINE, score: 0.7 },
          { wine: OTHER, score: 0.68 },
        ],
      }),
    );
    expect(review).toMatchObject({ status: "choose", match: null, offered: [WINE, OTHER] });
  });

  it("nothing known: a new wine from the label's fields", () => {
    const review = reviewOf(result());
    expect(review.status).toBe("new");
    expect(review.startsNew).toBe(true);
    expect(review.startedFrom).toBe("label");
    expect(review.start).toEqual({
      producer: "Domaine Fictif",
      name: "Cuvée Exemple",
      type: "red",
      countryCode: "FR",
      region: "Bourgogne",
      appellation: "",
      grapes: "",
    });
  });

  it("not read: empty fields, to fill in", () => {
    const review = reviewOf(result({ outcome: "unread", facts: null, reason: "not-a-label" }));
    expect(review).toMatchObject({ status: "unread", start: EMPTY_FIELDS, startedFrom: "none" });
    expect(review.hardToRead).toBe(false);
  });

  it("a part read with low confidence asks to check the details", () => {
    const review = reviewOf(
      result({ facts: facts({ confidence: { producer: "high", name: "low", year: "high" } }) }),
    );
    expect(review.hardToRead).toBe(true);
  });

  it("a remembered photo, and a catalogue wine named by the printed text, are said as such", () => {
    expect(reviewOf(result({ remembered: true })).startedFrom).toBe("remembered");
    expect(reviewOf(result({ fromText: true })).startedFrom).toBe("catalog");
  });
});

describe("the kind, when the label does not name it (wine-type-hint)", () => {
  it("the grape settles it, marked as suggested (the owner's test bottle had no 'white' on it)", () => {
    const review = reviewOf(result({ facts: facts({ type: null, grapes: ["Chardonnay"] }) }));
    expect(review.hintedType).toBe("white");
    expect(review.start.type).toBe("white");
    expect(review.typeNote).toEqual({ kind: "suggested", type: "white", from: "grape" });
    const barolo = reviewOf(
      result({ facts: facts({ type: null, grapes: [], region: null, appellation: "Barolo" }) }),
    );
    expect(barolo.start.type).toBe("red");
    expect(barolo.typeNote).toEqual({ kind: "suggested", type: "red", from: "appellation" });
    expect(newWineOrigins(review, review.start).type.source).toBe("suggested");
  });

  it("once the person changes the suggestion, it is their own", () => {
    const review = reviewOf(result({ facts: facts({ type: null, grapes: ["Chardonnay"] }) }));
    expect(newWineOrigins(review, { ...review.start, type: "sparkling" }).type.source).toBe(
      "typed",
    );
  });

  it("grapes of different kinds settle nothing: the kind is to be chosen", () => {
    const review = reviewOf(
      result({ facts: facts({ type: null, grapes: ["Chardonnay", "Pinot Noir"] }) }),
    );
    expect(review.hintedType).toBeNull();
    expect(review.start.type).toBeNull();
    expect(review.typeNote).toEqual({ kind: "unclear" });
    expect(fieldsProblem(review.start)).toBe("type");
  });

  it("a label that names its kind needs no note", () => {
    expect(reviewOf(result()).typeNote).toBeNull();
  });
});

describe("the new wine's fields", () => {
  it("make a wine the server accepts, or say what is missing first", () => {
    const fields = reviewOf(result()).start;
    expect(newWineOf(fields)).toMatchObject({ producer: "Domaine Fictif", type: "red" });
    expect(fieldsProblem({ ...fields, producer: " " })).toBe("producer");
    expect(fieldsProblem({ ...fields, name: "" })).toBe("name");
    expect(fieldsProblem({ ...fields, type: null })).toBe("type");
    expect(fieldsProblem(fields)).toBeNull();
    expect(newWineOf({ ...fields, countryCode: "  ", region: "" })).not.toHaveProperty(
      "countryCode",
    );
  });
});

describe("a wine the household has already", () => {
  const typed = {
    producer: "Domaine Fictif",
    name: "Cuvée Exemple",
    type: "red" as const,
    countryCode: "FR",
    region: "",
  };
  const near = (fields: Partial<typeof typed>, own = [WINE], shown: WineSummary[] = []) =>
    nearlyOwn({ ...typed, ...fields }, own, shown).map((n) => n.wine.id);

  it("is pointed out under a new wine that is the same, or only spelled otherwise", () => {
    expect(near({})).toEqual([WINE.id]);
    expect(near({ name: "Cuvee Exemples" })).toEqual([WINE.id]);
    const estate = { ...WINE, producer: "Château Exemplaire" };
    expect(near({ producer: "Chateau Exemplair" }, [estate])).toEqual([WINE.id]);
    expect(nearlyOwn(typed, [WINE], [])[0]!.reasons).toEqual(["own_identity"]);
    expect(nearlyOwn({ ...typed, name: "Cuvée Exemples" }, [WINE], [])[0]!.reasons).toEqual([
      "own_similar",
    ]);
  });

  it("is not every wine of that producer, nor one from another country", () => {
    expect(near({ name: "Vieilles Vignes" })).toEqual([]);
    expect(near({ countryCode: "IT" })).toEqual([]);
  });

  it("is not offered a second time, nor before producer and name are both there", () => {
    expect(near({}, [WINE], [WINE])).toEqual([]);
    expect(near({ name: " " })).toEqual([]);
    expect(near({ producer: "D" })).toEqual([]);
    expect(near({}, [])).toEqual([]);
  });

  it("says why the server offers it, and nothing for a reason this app does not know", () => {
    const scan = result({
      outcome: "choose",
      matches: [{ wine: WINE, score: 0.8 }],
      resolution: {
        status: "ambiguous",
        reasons: { [WINE.id]: ["type_differs", "later_reason", "own_similar"] },
      },
    });
    expect(whyOf(scan, WINE.id)).toEqual(["type_differs", "own_similar"]);
    expect(whyOf(scan, OTHER.id)).toEqual([]);
    expect(whyOf(result(), WINE.id)).toEqual([]);
  });
});

describe("where each part of a wine comes from", () => {
  it("groups the parts by source, and names what the label says differently", () => {
    const scan = result({
      outcome: "found",
      facts: facts({ countryCode: "BE", region: null }),
      matches: [{ wine: WINE, score: 0.9 }],
    });
    const origins = existingOrigins(WINE, scan);
    const groups = groupedSources(origins);
    expect(groups.flatMap((g) => g.fields).sort()).toEqual(
      ["countryCode", "name", "producer", "region", "type"].sort(),
    );
    // Another country is a conflict. A region is said at many levels: another one is not. And a country that does
    // not fit the label's own region says nothing about this wine.
    expect(conflictsOf(origins)).toEqual([{ field: "countryCode", value: "BE" }]);
    for (const countryCode of ["FR", "BE"]) {
      const other = result({
        outcome: "found",
        facts: facts({ countryCode, region: "Côte de Nuits" }),
        matches: [{ wine: WINE, score: 0.9 }],
      });
      expect(conflictsOf(existingOrigins(WINE, other))).toEqual([]);
    }
    expect(origins.producer.source).toBe("label");
  });

  it("the vintage: from the label, to check when hard to read, or remembered", () => {
    expect(vintageSource(result())).toBe("label");
    expect(
      vintageSource(
        result({ facts: facts({ confidence: { producer: "high", name: "high", year: "low" } }) }),
      ),
    ).toBe("labelCheck");
    expect(vintageSource(result({ remembered: true }))).toBe("remembered");
    expect(vintageSource(result({ facts: null, outcome: "unread" }))).toBe("unknown");
  });
});

describe("the place on the label", () => {
  const start = (overrides: Record<string, unknown>) =>
    reviewOf(result({ facts: facts({ region: null, ...overrides }) }));

  it("starts with the appellation, and marks the country and region that follow from it as worked out", () => {
    const review = start({ appellation: "Pauillac", derived: ["countryCode"] });
    expect(review.start).toMatchObject({
      countryCode: "FR",
      region: "Bordeaux",
      appellation: "Pauillac",
    });
    const origins = newWineOrigins(review, review.start);
    expect(origins.countryCode.source).toBe("suggested");
    expect(origins.region.source).toBe("suggested");
    expect(origins.appellation.source).toBe("label");
    expect(newWineOf(review.start)).toMatchObject({ region: "Bordeaux", appellation: "Pauillac" });
    // what the person changes is theirs
    expect(newWineOrigins(review, { ...review.start, region: "Médoc" }).region.source).toBe(
      "typed",
    );
  });

  it("keeps the country the label reading gave, also when the region is elsewhere", () => {
    expect(start({ countryCode: "DE", region: "Valais" }).start.countryCode).toBe("DE");
  });

  it("takes fields kept by an older app, which had no appellation", () => {
    const { appellation: _none, ...older } = EMPTY_FIELDS;
    expect(newWineOf({ ...older, producer: "A", name: "B", type: "red" })).not.toBeNull();
  });
});
