import type { CatalogSearchHit, CellarItem, WineSummary } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { EMPTY_FIELDS } from "../../scan/review";
import {
  fieldsAfterSearch,
  inCellarOf,
  OWN_AT_REST,
  ownWinesFirst,
  ownWinesOf,
  searchStart,
} from "./own-wines";
import { filterWines, hitOf, type SearchHit, type SearchState } from "./search";

const own = (id: string, name = id): WineSummary => ({
  id,
  producer: "Château Fictif",
  name,
  type: "red",
  countryCode: null,
  region: null,
});

const hit = (id: string, source: CatalogSearchHit["source"]) =>
  hitOf({
    kind: source === "provider" ? "record" : "wine",
    wineId: source === "provider" ? null : id,
    recordId: source === "provider" ? id : null,
    producer: "Château Fictif",
    name: id,
    type: "red",
    source,
    bottles: source === "owned" ? 2 : 0,
  } as CatalogSearchHit)!;
const found = (results: SearchHit[]): SearchState => ({
  input: "fictif",
  query: "fictif",
  status: "ready",
  results,
  local: false,
});
const ids = (state: ReturnType<typeof ownWinesFirst>) => state.results.map((r) => r.wine.id);

describe("searching my wines from a scan", () => {
  it("puts the household's own wines first and keeps the search's order in each group", () => {
    const state = ownWinesFirst(
      found([
        hit("c1", "catalog"),
        hit("h1", "household"),
        hit("c2", "catalog"),
        hit("o1", "owned"),
      ]),
    );
    expect(ids(state)).toEqual(["h1", "o1", "c1", "c2"]);
    expect(state).toMatchObject({ input: "fictif", status: "ready" });
  });

  it("leaves out an external record: it is no wine to choose", () => {
    expect(ids(ownWinesFirst(found([hit("r1", "provider"), hit("o1", "owned")])))).toEqual(["o1"]);
    expect(ownWinesFirst(found([hit("r1", "provider")])).results).toEqual([]);
  });

  it("keeps the household's list as it is where there is no search", () => {
    const local = filterWines([own("a"), own("b")], "fictif");
    expect(ids(ownWinesFirst({ ...found(local), local: true }))).toEqual(["a", "b"]);
    // that list holds the catalogue's wines too: they are not the household's
    const mixed = filterWines([{ ...own("a"), catalog: true }, own("b")], "fictif");
    expect(ids(ownWinesFirst({ ...found(mixed), local: true }))).toEqual(["b", "a"]);
  });

  it("answers from the cellar on the phone while the search is on its way, waits, or cannot be reached", () => {
    const cellar = [own("w1", "Grand Vin"), own("w2", "Blanc")];
    for (const status of ["loading", "limited", "offline", "error"] as const) {
      const state = ownWinesFirst(
        { ...found([]), status, query: null, input: "fictif gr" },
        cellar,
      );
      expect(ids(state)).toEqual(["w1"]);
      expect(state.status).toBe(status); // what is wrong is still said
    }
  });

  it("drops what the search before found as soon as something else is typed", () => {
    const before = found([hit("c1", "catalog"), hit("w9", "household")]);
    const state = ownWinesFirst({ ...before, status: "loading", input: "fictif blanc" }, [
      own("w1", "Grand Vin"),
      own("w2", "Blanc"),
    ]);
    expect(ids(state)).toEqual(["w2"]);
  });

  it("never misses a wine of the cellar the search's short list left out, and shows none twice", () => {
    const state = ownWinesFirst(found([hit("c1", "catalog"), hit("w1", "owned")]), [
      own("w1"),
      own("w2"),
    ]);
    expect(ids(state)).toEqual(["w1", "w2", "c1"]);
  });

  it("with nothing typed, the first wines of the cellar stand there", () => {
    const many = Array.from({ length: OWN_AT_REST + 3 }, (_, i) => own(`w${i}`));
    const rest = { ...found([]), input: "", query: null, status: "idle" as const };
    expect(ids(ownWinesFirst(rest, many))).toEqual(many.slice(0, OWN_AT_REST).map((w) => w.id));
    expect(ownWinesFirst(rest).results).toEqual([]); // the cellar is not known (yet): nothing is claimed
  });

  it("counts a wine's vintages together", () => {
    const item = (wineId: string, year: number, count: number) =>
      ({
        vintageId: `${wineId}-${year}`,
        wineId,
        producer: "Château Fictif",
        wineName: wineId,
        type: "red",
        year,
        region: null,
        countryCode: null,
        count,
      }) as CellarItem;
    const cellar = ownWinesOf([item("w1", 2018, 2), item("w2", 2020, 1), item("w1", 2019, 3)]);
    expect(cellar.wines).toEqual([own("w1"), own("w2")]);
    expect([...cellar.bottles]).toEqual([
      ["w1", 5],
      ["w2", 1],
    ]);
  });

  it("none of them: the new wine keeps its fields; only a label that gave nothing takes what was typed", () => {
    const read = { ...EMPTY_FIELDS, producer: "Château Fictif", name: "Grand Vin" };
    expect(fieldsAfterSearch(read, "château")).toBe(read);
    expect(fieldsAfterSearch(EMPTY_FIELDS, " Grand Vin ")).toEqual({
      ...EMPTY_FIELDS,
      name: "Grand Vin",
    });
    expect(fieldsAfterSearch(EMPTY_FIELDS, " ")).toBe(EMPTY_FIELDS);
  });

  it("starts with the producer as the label gave it, as on the web, else the wine's name", () => {
    expect(searchStart({ name: "Grand Vin", producer: " Château Fictif " })).toBe("Château Fictif");
    expect(searchStart({ name: "Grand Vin", producer: "" })).toBe("Grand Vin");
    expect(searchStart({ name: "X", producer: null })).toBe("");
  });
});

describe("whether the household has the wine, for the check list", () => {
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
