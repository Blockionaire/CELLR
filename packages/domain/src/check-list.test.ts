import { describe, expect, it } from "vitest";
import "./cellar"; // first, as in the index: it and grapes.ts need each other
import type { WineSummary } from "./cellar";
import { checkListOf, inCellarOf, toLookAt, type CheckInput } from "./check-list";

const NOW = new Date("2026-12-29T12:00:00Z");
const input = (over: Partial<CheckInput> = {}, fields = {}): CheckInput => ({
  fields: {
    producer: "Trimbach",
    name: "Cuvée Frédéric Emile",
    type: "white",
    countryCode: "FR",
    region: "Alsace",
    appellation: "",
    grapes: "Riesling",
    ...fields,
  },
  label: "read",
  year: 2017,
  inCellar: { kind: "new" },
  ...over,
});
const said = (i: CheckInput) =>
  checkListOf(i, NOW).map(
    ({ key, state, says }) =>
      `${key} ${state} ${"text" in says ? says.text : "check" in says ? says.check.kind : says.unknownGrapes.join()}`,
  );

describe("the check list of a bottle", () => {
  it("ticks what was checked and fits", () => {
    expect(said(input())).toEqual([
      "label ok labelRead",
      "maker ok makerOk",
      "place ok placeOk",
      "grapes ok grapesOk",
      "year ok yearOk",
      "cellar ok cellarNew",
    ]);
    expect(toLookAt(checkListOf(input(), NOW))).toBe(0);
  });

  it("never ticks what could not be checked", () => {
    expect(
      said(
        input(
          { label: "unread", inCellar: { kind: "unknown" }, year: null },
          { region: "Clos Inconnu", grapes: "Pugnitello" },
        ),
      ),
    ).toEqual([
      "label unknown labelUnread",
      "maker ok makerOk",
      "place unknown placeUnknown",
      "grapes unknown Pugnitello",
      "year ok yearNone",
      "cellar unknown cellarUnknown",
    ]);
    // one name known, the other not: not all of it was checked
    expect(said(input({}, { appellation: "Clos Inconnu" }))[2]).toBe("place unknown placeUnknown");
    expect(said(input({}, { countryCode: "", region: "", grapes: "" })).slice(2, 4)).toEqual([
      "place unknown placeNone",
      "grapes unknown grapesNone",
    ]);
  });

  it("names what to look at, and the field it is in", () => {
    const lines = checkListOf(
      input(
        { label: "hard", year: 2028, inCellar: { kind: "near" } },
        { producer: "Riesling", type: "red", countryCode: "IT", grapes: "Reisling" },
      ),
      NOW,
    );
    expect(lines.map((l) => [l.key, l.state, l.field])).toEqual([
      ["label", "check", null],
      ["maker", "check", "producer"],
      ["place", "check", "countryCode"],
      ["grapes", "check", "grapes"],
      ["year", "impossible", "year"],
      ["cellar", "check", null],
    ]);
    expect(toLookAt(lines)).toBe(6);
  });

  it("asks for what is missing, and for a vintage that was hard to read", () => {
    expect(
      said(input({ year: undefined }, { producer: " ", type: null })).filter((l) =>
        / check /.test(l),
      ),
    ).toEqual(["maker check makerMissing", "type check typeMissing", "year check yearMissing"]);
    expect(said(input({ yearUnsure: true }))).toContain("year check yearHard");
  });

  it("says of a wine that is there only what was looked at", () => {
    expect(
      said({ fields: null, label: null, year: 2017, inCellar: { kind: "has", bottles: 3 } }),
    ).toEqual(["year ok yearOk", "cellar ok cellarHas"]);
  });
});

describe("whether the household has the wine", () => {
  const own = (id: string, name: string): WineSummary => ({
    id,
    producer: "Château Fictif",
    name,
    type: "red",
    countryCode: null,
    region: null,
  });
  const cellar = {
    wines: [own("a", "Grand Vin"), own("b", "Second Vin")],
    bottles: new Map([["a", 3]]),
    loaded: true,
  };
  const typed = { producer: "chateau fictif", name: "Grand vin", type: "red" as const };

  it("says how many there are of exactly this wine, however it is written", () => {
    expect(inCellarOf(typed, cellar)).toEqual({ kind: "has", bottles: 3 });
    expect(inCellarOf(own("a", "Grand Vin"), cellar)).toEqual({ kind: "has", bottles: 3 });
    // another kind of the same name is another wine; one without bottles is not in the cellar
    expect(inCellarOf({ ...typed, type: "white" }, cellar)).toEqual({ kind: "new" });
    expect(inCellarOf(own("b", "Second Vin"), cellar)).toEqual({ kind: "new" });
  });

  it("says that it is nearly one of theirs, and never 'new' without the cellar", () => {
    expect(inCellarOf({ ...typed, name: "Grand Vins" }, cellar, 1)).toEqual({ kind: "near" });
    expect(inCellarOf(typed, { wines: [], bottles: new Map(), loaded: false })).toEqual({
      kind: "unknown",
    });
    expect(inCellarOf({ ...typed, producer: " " }, cellar)).toBeNull();
  });
});
