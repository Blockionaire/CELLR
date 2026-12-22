import type { ScanResult, WineSummary } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  conflictsOf,
  EMPTY_FIELDS,
  existingOrigins,
  fieldsProblem,
  groupedSources,
  newWineOf,
  newWineOrigins,
  reviewOf,
  vintageSource,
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
    expect(review.typeNote).toEqual({ kind: "suggested", type: "white" });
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

describe("where each part of a wine comes from", () => {
  it("groups the parts by source, and names what the label says differently", () => {
    const scan = result({
      outcome: "found",
      facts: facts({ countryCode: "BE", region: "Côte de Nuits" }),
      matches: [{ wine: WINE, score: 0.9 }],
    });
    const origins = existingOrigins(WINE, scan);
    const groups = groupedSources(origins);
    expect(groups.flatMap((g) => g.fields).sort()).toEqual(
      ["countryCode", "name", "producer", "region", "type"].sort(),
    );
    // A region is said at many levels: another one is no conflict. Another country is.
    expect(conflictsOf(origins)).toEqual([{ field: "countryCode", value: "BE" }]);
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
