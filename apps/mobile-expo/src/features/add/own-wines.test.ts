import type { CatalogSearchHit } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { ownWinesFirst, searchStart } from "./own-wines";
import { filterWines, hitOf, type SearchHit, type SearchState } from "./search";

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
    const wine = (id: string) => ({
      id,
      producer: "Château Fictif",
      name: id,
      type: "red" as const,
      countryCode: null,
      region: null,
    });
    const local = filterWines([wine("a"), wine("b")], "fictif");
    expect(ids(ownWinesFirst({ ...found(local), local: true }))).toEqual(["a", "b"]);
  });

  it("starts with the wine's name as the label gave it, else its producer", () => {
    expect(searchStart({ name: " Grand Vin ", producer: "Château Fictif" })).toBe("Grand Vin");
    expect(searchStart({ name: "", producer: "Château Fictif" })).toBe("Château Fictif");
    expect(searchStart({ name: "X", producer: null })).toBe("");
  });
});
