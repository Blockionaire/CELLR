import { describe, expect, it } from "vitest";
import type { CellarItem } from "./cellar";
import { bestValue, buildTasteProfile, NO_PREFERENCES, type TasteTasting } from "./taste";
import { cellarForTaste, isAbout, ratedLow, suitsTaste } from "./taste-match";

let n = 0;
const tasted = (over: Partial<TasteTasting>): TasteTasting => {
  n += 1;
  return {
    wineId: `w${n}`,
    vintageId: `v${n}`,
    producer: `P${n}`,
    wineName: `W${n}`,
    year: 2018,
    type: "red",
    region: null,
    appellation: null,
    score: 9,
    grapes: [],
    structure: null,
    ...over,
  };
};
const three = (over: Partial<TasteTasting>) => [tasted(over), tasted(over), tasted(over)];
const profile = (tastings: TasteTasting[]) => buildTasteProfile(tastings, NO_PREFERENCES);
const wine = (over: Partial<CellarItem> = {}) =>
  ({
    vintageId: "x",
    type: "red",
    producer: "Someone",
    region: null,
    count: 1,
    drink: { phase: "ready", urgency: 5 },
    ...over,
  }) as CellarItem;

describe("favourite producers, and what is almost a favourite", () => {
  it("a producer needs three different wines I rated highly, as a region does", () => {
    const view = profile([...three({ producer: "Domaine Fictif" }), tasted({ producer: "Other" })]);
    expect(view.overview.favouriteProducers).toMatchObject([{ key: "Domaine Fictif", wines: 3 }]);
    expect(profile(three({ producer: "Domaine Fictif", score: 5 })).overview).toMatchObject({
      favouriteProducers: [],
    });
  });

  it("says what one more wine would make a favourite, and never one I did not like", () => {
    const { nearly } = profile([
      tasted({ region: "Rioja" }),
      tasted({ region: "Rioja" }),
      tasted({ region: "Jura", score: 4 }),
      tasted({ region: "Jura", score: 4 }),
      tasted({ region: "Mosel" }),
    ]).overview;
    expect(nearly).toEqual([{ kind: "region", key: "Rioja", wines: 2 }]);
  });
});

describe("whether a wine suits my taste", () => {
  it("by its producer, region or grape among wines of the same kind, whatever the accents and capitals", () => {
    const view = profile(three({ region: "Côte de Nuits", grapes: ["Pinot Noir"] }));
    expect(suitsTaste(view, wine({ region: "cote de nuits" }))).toEqual({
      kind: "region",
      key: "Côte de Nuits",
      wines: 3,
      average: 4.5,
    });
    expect(suitsTaste(view, wine({ grapes: ["Pinot Noir"] }))).toMatchObject({ kind: "grape" });
    expect(suitsTaste(view, wine({ region: "Rioja" }))).toBeNull();
    expect(suitsTaste(view, wine())).toBeNull();
  });

  it("three great red Burgundies say nothing about a white one, nor about red wine as such", () => {
    const view = profile(three({ region: "Bourgogne" }));
    expect(suitsTaste(view, wine({ type: "white", region: "Bourgogne" }))).toBeNull();
    expect(view.overview.favouriteStyles).toMatchObject([{ key: "red" }]);
    expect(suitsTaste(view, wine({ region: "Rioja" }))).toBeNull();
  });

  it("gives the favourite I rate highest, and answers for a server that does not know producers yet", () => {
    const view = profile([
      ...three({ region: "Rioja", producer: "Bodega Ficticia", score: 10 }),
      tasted({ region: "Rioja", score: 7 }),
    ]);
    const rioja = wine({ region: "Rioja", producer: "Bodega Ficticia" });
    expect(suitsTaste(view, rioja)).toMatchObject({ kind: "producer", average: 5 });
    delete view.byType.red!.favouriteProducers;
    expect(suitsTaste(view, rioja)).toMatchObject({ kind: "region" });
  });

  it("a kind of wine is a favourite of its own, for the way to it in the cellar", () => {
    expect(isAbout("style", "red", wine())).toBe(true);
    expect(isAbout("style", "white", wine())).toBe(false);
  });
});

describe("the bottles in my cellar that suit my taste", () => {
  const view = profile([
    ...three({ region: "Rioja", score: 10 }),
    ...three({ region: "Barolo", score: 8 }),
  ]);
  const item = (id: string, region: string, phase: "ready" | "young", urgency = 5, count = 1) =>
    wine({ vintageId: id, region, count, drink: { phase, urgency } as CellarItem["drink"] });

  it("what can be opened first, then the highest favourite, then the most pressing", () => {
    const list = [
      item("young-rioja", "Rioja", "young"),
      item("barolo", "Barolo", "ready"),
      item("rioja-later", "Rioja", "ready", 9),
      item("rioja-now", "Rioja", "ready", 1),
      item("jura", "Jura", "ready"),
      item("none-left", "Barolo", "ready", 0, 0),
    ];
    expect(cellarForTaste(view, list).map((s) => s.item.vintageId)).toEqual([
      "rioja-now",
      "rioja-later",
      "barolo",
    ]);
  });

  it("knows which wines I rated low, by the mean of my stars; one without stars says nothing", () => {
    const low = ratedLow([
      { wineId: "bad", score: 4 },
      { wineId: "mixed", score: 6 },
      { wineId: "mixed", score: 9 },
      { wineId: "words-only", score: null },
    ]);
    expect([...low]).toEqual(["bad"]);
  });

  it("nothing without a favourite", () => {
    expect(cellarForTaste(profile([]), [item("a", "Rioja", "ready")])).toEqual([]);
  });
});

describe("the wines I liked that cost least", () => {
  it("only wines of four stars or more with a known price, cheapest first, each wine once", () => {
    const list = [
      tasted({ wineId: "a", vintageId: "a1", score: 9 }),
      tasted({ wineId: "a", vintageId: "a2", score: 9 }),
      tasted({ wineId: "b", vintageId: "b1", score: 10 }),
      tasted({ wineId: "c", vintageId: "c1", score: 8 }),
      tasted({ wineId: "d", vintageId: "d1", score: 6 }),
      tasted({ wineId: "e", vintageId: "e1", score: 9 }),
    ];
    const paid = new Map([
      ["a1", 1000],
      ["a2", 2000],
      ["b1", 900],
      ["c1", 4000],
      ["d1", 100],
    ]);
    expect(bestValue(list, paid).map((w) => [w.vintageId, w.paidCents])).toEqual([
      ["b1", 900],
      ["a1", 1500],
      ["c1", 4000],
    ]);
  });

  it("nothing until three such wines have a price", () => {
    const list = three({});
    const [first, second] = list;
    const paid = new Map([
      [first!.vintageId, 1000],
      [second!.vintageId, 1200],
    ]);
    expect(bestValue(list, paid)).toEqual([]);
  });
});
