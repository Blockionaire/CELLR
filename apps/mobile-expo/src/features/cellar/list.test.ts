import { NO_FILTERS, countryName } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { DRINK, item } from "./fixtures";
import {
  START,
  activeChoices,
  askQuestion,
  filterChips,
  isNarrowed,
  isQuestion,
  placeLineOf,
  searchIndex,
  shownOf,
  stripsOf,
  toggle,
  visibleItems,
  withoutChip,
} from "./list";

const ITEMS = [
  item({ vintageId: "a", producer: "Château Éclat", wineName: "Grand Vin", countryCode: "FR" }),
  item({
    vintageId: "b",
    producer: "Bodega Ficticia",
    wineName: "Tinto",
    type: "white",
    year: 2012,
    region: "Rioja",
    countryCode: "ES",
    places: ["Wine fridge"],
    unplaced: 0,
    favorite: true,
  }),
  item({ vintageId: "c", producer: "Weingut Muster", wineName: "Riesling", countryCode: "DE" }),
];
const nl = (code: string | null) => countryName(code, "nl");
const show = (choice: Partial<typeof START>, index = searchIndex(ITEMS, nl)) =>
  visibleItems(ITEMS, index, { ...START, ...choice }).map((i) => i.vintageId);

describe("the cellar list", () => {
  it("shows everything, in the server's order, before anything is chosen", () => {
    expect(show({})).toEqual(["a", "b", "c"]);
    expect(isNarrowed(START)).toBe(false);
    expect(activeChoices(START)).toBe(0);
  });

  it("finds a wine by any word, ignoring accents and case, every word must match", () => {
    expect(show({ query: "eclat" })).toEqual(["a"]);
    expect(show({ query: "  TINTO   2012 " })).toEqual(["b"]);
    expect(show({ query: "tinto 2019" })).toEqual([]);
    expect(show({ query: "wine fridge" })).toEqual(["b"]);
  });

  it("finds a wine by its country in the person's language", () => {
    expect(show({ query: "spanje" })).toEqual(["b"]);
    expect(
      show(
        { query: "spain" },
        searchIndex(ITEMS, (c) => countryName(c, "en")),
      ),
    ).toEqual(["b"]);
  });

  it("finds a wine by its appellation, its grapes under any name, and the household's own notes", () => {
    const wines = [
      item({ vintageId: "a", appellation: "Gevrey-Chambertin", grapes: ["Pinot Noir"] }),
      item({ vintageId: "b", grapes: ["Syrah"], notes: ["Van tante Mien, met kerst"] }),
    ];
    // the other names come once, for the whole list
    const index = searchIndex(wines, nl, { Syrah: ["Shiraz"] });
    const find = (query: string) =>
      visibleItems(wines, index, { ...START, query }).map((i) => i.vintageId);
    expect(find("gevrey")).toEqual(["a"]);
    expect(find("pinot")).toEqual(["a"]);
    expect(find("shiraz 2019")).toEqual(["b"]);
    expect(find("kerst")).toEqual(["b"]);
    expect(find("pinot kerst")).toEqual([]);
  });

  it("narrows by filters and orders as chosen, and counts both on the Filter button", () => {
    const choice = {
      ...START,
      filters: { ...NO_FILTERS, types: ["red" as const] },
      sort: "producer" as const,
    };
    expect(visibleItems(ITEMS, searchIndex(ITEMS, nl), choice).map((i) => i.vintageId)).toEqual([
      "a",
      "c",
    ]);
    expect(activeChoices(choice)).toBe(2);
    expect(isNarrowed(choice)).toBe(true);
    expect(show({ filters: { ...NO_FILTERS, favoritesOnly: true } })).toEqual(["b"]);
  });

  it("shows each active filter as a chip, and taking one off leaves the others", () => {
    const filters = {
      ...NO_FILTERS,
      favoritesOnly: true,
      types: ["red" as const],
      countries: ["FR", "ES"],
    };
    const chips = filterChips(filters);
    expect(chips).toEqual([
      { group: "favorites" },
      { group: "types", value: "red" },
      { group: "countries", value: "FR" },
      { group: "countries", value: "ES" },
    ]);
    expect(withoutChip(filters, chips[2]!)).toEqual({ ...filters, countries: ["ES"] });
    expect(withoutChip(filters, chips[0]!)).toEqual({ ...filters, favoritesOnly: false });
  });

  it("toggles a choice on and off", () => {
    expect(toggle(["FR"], "ES")).toEqual(["FR", "ES"]);
    expect(toggle(["FR", "ES"], "FR")).toEqual(["ES"]);
  });

  it("says where the bottles are in one line", () => {
    expect(placeLineOf({ places: ["Wine fridge", "Rack"], unplaced: 0 })).toEqual({
      first: "Wine fridge",
      more: 1,
    });
    expect(placeLineOf({ places: [], unplaced: 2 })).toEqual({ first: null, more: 0 });
  });

  it("keeps every chip in place, counting what a tap would show with the rest as it is", () => {
    const wines = [
      item({ vintageId: "a", type: "red", drink: { ...DRINK, phase: "past" }, favorite: true }),
      item({ vintageId: "b", type: "red", drink: { ...DRINK, phase: "young" } }),
      item({ vintageId: "c", type: "white", drink: { ...DRINK, phase: "young" } }),
    ];
    const strips = (filters = {}, query = "") =>
      stripsOf(wines, searchIndex(wines, nl), { query, filters: { ...NO_FILTERS, ...filters } });
    expect(strips()).toEqual({
      types: [
        { value: "red", count: 2 },
        { value: "white", count: 1 },
      ],
      phases: [
        { value: "past", count: 1 },
        { value: "young", count: 2 },
      ],
      favorites: 1,
    });
    // "White" on: no white wine is past its best; the types still count what each of them would show
    expect(strips({ types: ["white"] })).toEqual({
      types: strips().types,
      phases: [
        { value: "past", count: 0 },
        { value: "young", count: 1 },
      ],
      favorites: 0,
    });
    expect(strips({}, "nothing like it").phases.map((f) => f.count)).toEqual([0, 0]);
    expect(stripsOf([wines[1]!], new Map(), START).favorites).toBeNull();
  });

  it("the sheet's three questions are shortcuts to the same stages as the chips", () => {
    expect(askQuestion([], "soon")).toEqual(["ready", "past"]);
    expect(isQuestion(["past", "ready"], "soon")).toBe(true);
    expect(isQuestion(["past"], "soon")).toBe(false);
    expect(askQuestion(["past"], "soon")).toEqual(["ready", "past"]);
    expect(askQuestion(["past", "ready"], "soon")).toEqual([]);
  });

  it("adds up what is shown: wines, bottles and their worth", () => {
    const worth = (cents: number) => ({
      cents,
      counted: 2,
      unknown: 1,
      otherCurrency: 0,
    });
    expect(
      shownOf([item({ count: 3, worth: worth(500) }), item({ count: 3, worth: worth(700) })]),
    ).toEqual({
      wines: 2,
      bottles: 6,
      worth: { cents: 1200, counted: 4, unknown: 2, otherCurrency: 0 },
      basis: { own: 0, estimated: 4 },
    });
    expect(shownOf([item({ count: 3 })])).toEqual({
      wines: 1,
      bottles: 3,
      worth: null,
      basis: null,
    });
    expect(
      shownOf([
        item({ worth: { ...worth(500), own: true } }),
        item({ worth: { ...worth(700), counted: 3 } }),
      ]).basis,
    ).toEqual({ own: 2, estimated: 3 });
    expect(shownOf([]).worth).toBeNull();
  });

  it("stays quick with several hundred wines: the index is built once, a search reads it", () => {
    const many = Array.from({ length: 600 }, (_, n) =>
      item({ vintageId: `v-${n}`, wineName: `Wine ${n}`, year: 1990 + (n % 30) }),
    );
    const index = searchIndex(many, nl);
    const started = performance.now();
    for (let i = 0; i < 50; i += 1) visibleItems(many, index, { ...START, query: "wine 59" });
    expect(visibleItems(many, index, { ...START, query: "wine 599" })).toHaveLength(1);
    expect((performance.now() - started) / 50).toBeLessThan(20);
  });
});
