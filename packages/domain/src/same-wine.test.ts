import { describe, expect, it } from "vitest";
import type { WineSummary } from "./cellar";
import { nearlyOwn } from "./near-wine";
import { mayBeThisWine, sameMaker } from "./same-wine";
import { matchLabel, suggestWine, type LabelFacts } from "./scan";
import { matchLabelSafely, resolveWine } from "./wine-resolver";
import { haveIt, sameYearFirst, wineYearsOf } from "./wine-years";

const facts = (over: Partial<LabelFacts> = {}): LabelFacts => ({
  producer: "Giacomo Conterno",
  name: null,
  year: 2019,
  nonVintage: false,
  type: "red",
  countryCode: "IT",
  region: "Piemonte",
  appellation: "Barolo",
  grapes: [],
  abv: null,
  volumeMl: null,
  confidence: { producer: "high", name: "high", year: "high" },
  ...over,
});
const wine = (producer: string, name: string, over: Partial<WineSummary> = {}): WineSummary => ({
  id: `${producer}|${name}`,
  producer,
  name,
  type: "red",
  countryCode: "IT",
  region: "Piemonte",
  ...over,
});
const offered = (read: LabelFacts, wines: readonly WineSummary[]) =>
  resolveWine(read, wines).candidates.map((c) => c.wine.id);

describe("the owner's Barolo: other producers' Barolos were suggested (29 December 2026)", () => {
  const others = [
    wine("Pio Cesare", "Barolo"),
    wine("Marchesi di Barolo", "Barolo"),
    wine("Aldo Conterno", "Barolo"),
    wine("Conterno Fantino", "Barolo", { catalog: true }),
  ];

  it("by the score alone they were: an equal name and country are nearly enough", () => {
    expect(matchLabel(facts(), others).outcome).toBe("choose");
  });

  it("none of them is suggested now, however the label gives the wine's name: it is a new wine", () => {
    for (const read of [facts(), facts({ name: "Barolo" }), facts({ name: "Barolo DOCG" })]) {
      expect(offered(read, others)).toEqual([]);
      expect(resolveWine(read, others).status).toBe("not_found");
      expect(matchLabelSafely(read, others)).toEqual({ outcome: "new", matches: [] });
    }
  });

  it("their own Barolo of this producer is, and only that one", () => {
    const own = wine("Giacomo Conterno", "Barolo");
    expect(offered(facts(), [...others, own])).toEqual([own.id]);
    expect(resolveWine(facts(), [...others, own])).toMatchObject({
      status: "exact_candidate",
      candidates: [{ reasons: ["own_identity"] }],
    });
  });

  it("the same when it is typed or put right by hand in the review", () => {
    const typed = {
      producer: "Giacomo Conterno",
      name: "Barolo",
      type: "red" as const,
      countryCode: "IT",
      region: "",
    };
    expect(nearlyOwn(typed, others, [])).toEqual([]);
    expect(
      nearlyOwn(
        { ...typed, producer: "Giacomo Contermo" },
        [...others, wine("Giacomo Conterno", "Barolo")],
        [],
      ).map((n) => n.wine.producer),
    ).toEqual(["Giacomo Conterno"]);
  });
});

describe("the producer", () => {
  it("is the same in another writing, with a word for the kind of house, or a slipped letter", () => {
    for (const [a, b] of [
      ["Azienda Agricola Vietti", "Vietti"],
      ["Az. Agr. Vietti", "VIETTI"],
      ["Château Léoville Poyferré", "Chateau Leoville-Poyferre"],
      ["Ch. Palmer", "Château Palmer"],
      ["F.lli Alessandria", "Fratelli Alessandria"],
      ["Château d'Yquem", "Yquem"],
      ["Giacomo Conterno", "Giacomo Contermo"],
      ["Gaja", "Gaia"],
      ["G.D. Vajra", "GD Vajra"],
      ["Bruno Giacosa", "Giacosa Bruno"],
    ] as const) {
      expect(sameMaker(a, b), `${a} / ${b}`).toBe(true);
      expect(sameMaker(b, a), `${b} / ${a}`).toBe(true);
    }
  });

  it("is another with the same surname, or with a word more", () => {
    for (const [a, b] of [
      ["Giacomo Conterno", "Aldo Conterno"],
      ["Giacomo Conterno", "Conterno Fantino"],
      ["Elio Grasso", "Silvio Grasso"],
      ["Bruno Giacosa", "Carlo Giacosa"],
      ["Giuseppe Rinaldi", "Francesco Rinaldi"],
      ["Louis Latour", "Château Latour"],
      ["Conterno", "Aldo Conterno"],
    ] as const)
      expect(sameMaker(a, b), `${a} / ${b}`).toBe(false);
  });

  it("is never told by a place alone: the word beside it then counts", () => {
    expect(sameMaker("Château de Pommard", "Domaine de Pommard")).toBe(false);
    expect(sameMaker("Marchesi di Barolo", "Barolo")).toBe(false);
    expect(sameMaker("Marchesi di Barolo", "MARCHESI DI BAROLO")).toBe(true);
    expect(sameMaker("Château Margaux", "Chateau Margaux")).toBe(true);
  });

  it("an appellation, a region or a grape that was read as the producer suggests nothing", () => {
    for (const producer of ["Barolo", "Piemonte", "Nebbiolo"])
      expect(offered(facts({ producer }), [wine(producer, "Barolo")]), producer).toEqual([]);
  });

  it("not read: nothing is suggested, and it is asked for", () => {
    const read = facts({ producer: null, name: "Monfortino" });
    expect(offered(read, [wine("Monfortino", "Monfortino")])).toEqual([]);
    expect(suggestWine(read)).toMatchObject({ producer: "", name: "Monfortino" });
  });
});

describe("the name", () => {
  const theirs = (...names: string[]) => names.map((name) => wine("Vietti", name));
  const read = (over: Partial<LabelFacts>) => facts({ producer: "Vietti", ...over });

  it("another cru of the same producer is another wine", () => {
    const own = theirs("Barolo Brunate", "Barolo Ravera", "Barolo");
    expect(offered(read({ name: "Barolo Lazzarito" }), own)).toEqual([]);
    expect(offered(read({ name: "Barolo Ravera" }), own)).toEqual(["Vietti|Barolo Ravera"]);
    expect(offered(read({ name: null }), own)).toEqual(["Vietti|Barolo"]);
    expect(offered(read({ name: "Barolo Riserva" }), own)).toEqual([]);
  });

  it("with the appellation beside it or not, a colour that is the wine's own, or a slip: one name", () => {
    expect(offered(read({ name: "Ravera" }), theirs("Barolo Ravera"))).toHaveLength(1);
    expect(offered(read({ name: "Barolo Ravera" }), theirs("Ravera"))).toHaveLength(1);
    expect(
      offered(read({ name: "Cannubi", appellation: null }), theirs("Canubbi")),
    ).toHaveLength(1);
    expect(
      offered(read({ name: "Perbacco Rosso", appellation: null }), theirs("Perbacco")),
    ).toHaveLength(1);
  });

  it("a label with the producer's name only: the wine called after the producer, or by its appellation", () => {
    const palmer = facts({
      producer: "Château Palmer",
      name: "Château Palmer",
      appellation: "Appellation Margaux Contrôlée",
      region: "Bordeaux",
      countryCode: "FR",
    });
    const of = (name: string) => wine("Château Palmer", name, { countryCode: "FR" });
    for (const name of ["Château Palmer", "Margaux"])
      expect(mayBeThisWine(palmer, of(name)), name).toBe(true);
    expect(mayBeThisWine(palmer, of("Alter Ego"))).toBe(false);
  });

  it("the white of their red is offered with that said, never found", () => {
    const own = wine("Vietti", "Langhe", { type: "white" });
    expect(resolveWine(read({ name: "Langhe" }), [own])).toMatchObject({
      status: "ambiguous",
      candidates: [{ reasons: ["type_differs"] }],
    });
  });
});

describe("the years there are of a suggested wine", () => {
  const years = wineYearsOf([
    { wineId: "a", year: 2016, count: 2 },
    { wineId: "a", year: 2012, count: 1 },
    { wineId: "b", year: 2019, count: 1 },
    { wineId: "b", year: null, count: 3 },
    { wineId: "c", year: 2019, count: 0 },
  ]);

  it("this very year, only others, or not known yet", () => {
    expect(haveIt(years, "b", 2019)).toEqual({ kind: "same", year: 2019, bottles: 1 });
    expect(haveIt(years, "b", null)).toEqual({ kind: "same", year: null, bottles: 3 });
    expect(haveIt(years, "a", 2019)).toEqual({ kind: "other", year: 2019, years: [2016, 2012] });
    expect(haveIt(years, "a", undefined)).toEqual({ kind: "unknown", years: [2016, 2012] });
    expect(haveIt(years, "c", 2019)).toBeNull();
  });

  it("the wine of which this very year is there comes first", () => {
    const wines = [{ id: "a" }, { id: "c" }, { id: "b" }];
    expect(sameYearFirst(wines, years, 2019).map((w) => w.id)).toEqual(["b", "a", "c"]);
    expect(sameYearFirst(wines, years, undefined)).toEqual(wines);
  });
});
