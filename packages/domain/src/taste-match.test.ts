import { describe, expect, it } from "vitest";
import type { CellarItem } from "./cellar";
import { bestValue, buildTasteProfile, NO_PREFERENCES, type TasteTasting } from "./taste";
import { cellarForTaste, isAbout, suitsTaste } from "./taste-match";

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
    wineId: "x",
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

  it("not of a pair I liked only one of, whatever its mean", () => {
    const pair = (a: number, b: number) =>
      profile([tasted({ region: "Jura", score: a }), tasted({ region: "Jura", score: b })]).overview
        .nearly;
    expect(pair(10, 4)).toEqual([]);
    expect(pair(7, 7)).toMatchObject([{ key: "Jura" }]);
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

  it("never a wine I rated low myself, by the mean of my stars; words without stars say nothing", () => {
    const rioja = { region: "Rioja" };
    const view = profile([
      ...three({ ...rioja, score: 10 }),
      tasted({ ...rioja, wineId: "bad", score: 4 }),
      tasted({ ...rioja, wineId: "mixed", score: 6 }),
      tasted({ ...rioja, wineId: "mixed", score: 9 }),
      tasted({ ...rioja, wineId: "words-only", score: null }),
    ]);
    expect(view.ratedLow?.wines).toEqual(["bad"]);
    expect(suitsTaste(view, wine({ ...rioja, wineId: "bad" }))).toBeNull();
    for (const wineId of ["mixed", "words-only", "new"])
      expect(suitsTaste(view, wine({ ...rioja, wineId }))).toMatchObject({ key: "Rioja" });
    const cellar = ["bad", "new"].map((id) => wine({ ...rioja, wineId: id, vintageId: id }));
    expect(cellarForTaste(view, cellar).map((s) => s.item.wineId)).toEqual(["new"]);
  });

  it("never a wine of a producer I rated low on average, though I like its region", () => {
    const rioja = { region: "Rioja" };
    const view = profile([
      ...three({ ...rioja, score: 10 }),
      tasted({ ...rioja, producer: "Bodega Mala", score: 4 }),
      tasted({ ...rioja, producer: "Bodega Mala", score: 6 }),
      // reds I love and whites I did not like
      ...three({ ...rioja, producer: "Bodega Doble", score: 10 }),
      ...three({ producer: "Bodega Doble", type: "white", score: 2 }),
      // only a white of theirs, and not a good one
      tasted({ producer: "Bodega Blanca", type: "white", score: 3 }),
    ]);
    const red = (producer: string) => suitsTaste(view, wine({ ...rioja, producer }));
    expect(red("bodega mala")).toBeNull();
    expect(red("Bodega Blanca")).toBeNull();
    expect(red("Bodega Doble")).toMatchObject({ average: 5 });
    expect(red("Never tasted")).toMatchObject({ kind: "region" });
    const cellar = ["Bodega Mala", "Never tasted"].map((producer) =>
      wine({ ...rioja, producer, vintageId: producer }),
    );
    expect(cellarForTaste(view, cellar).map((s) => s.item.producer)).toEqual(["Never tasted"]);
  });

  it("a wine I rated highly stays, whatever I think of the rest of its producer", () => {
    const mala = { region: "Rioja", producer: "Bodega Mala" };
    const view = profile([
      ...three({ region: "Rioja", score: 10 }),
      tasted({ ...mala, wineId: "their-best", score: 9 }),
      tasted({ ...mala, score: 2 }),
      tasted({ ...mala, score: 4 }),
    ]);
    expect(view.ratedLow).toMatchObject({
      producers: { red: ["Bodega Mala"] },
      exceptions: ["their-best"],
    });
    const of = (wineId: string) => wine({ ...mala, wineId, vintageId: wineId });
    expect(suitsTaste(view, of("their-best"))).toMatchObject({ key: "Rioja" });
    expect(suitsTaste(view, of("another"))).toBeNull();
    const cellar = cellarForTaste(view, [of("another"), of("their-best")]);
    expect(cellar.map((s) => s.item.wineId)).toEqual(["their-best"]);
  });

  it("makes the low producers ready once, not again for every wine", () => {
    let read = 0;
    const view = profile(three({ region: "Rioja" }));
    const producers = {
      get red() {
        read += 1;
        return ["Bodega Mala"];
      },
    };
    const cellar = Array.from({ length: 50 }, (_, i) =>
      wine({ region: "Rioja", producer: i % 2 ? "Bodega Mala" : "Other", vintageId: `c${i}` }),
    );
    const asked = { ...view, ratedLow: { wines: [], producers, exceptions: [] } };
    expect(cellarForTaste(asked, cellar, 50).length).toBeGreaterThan(0);
    expect(read).toBe(1);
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

  it("nothing without a favourite", () => {
    expect(cellarForTaste(profile([]), [item("a", "Rioja", "ready")])).toEqual([]);
  });
});

describe("the wines I liked that cost least", () => {
  const priced = (prices: number[], over: Partial<TasteTasting> = {}) => {
    const list = prices.map(() => tasted(over));
    return { list, paid: new Map(list.map((x, i) => [x.vintageId, prices[i]!])) };
  };

  it("the three cheapest of six or more, each wine once at the mean of its vintages", () => {
    const { list, paid } = priced([4000, 900, 3000, 5000, 2000]);
    const twice = [
      tasted({ wineId: "twice", vintageId: "t1" }),
      tasted({ wineId: "twice", vintageId: "t2" }),
    ];
    paid.set("t1", 1000).set("t2", 2000);
    const best = bestValue([...list, ...twice], paid);
    expect(best.map((w) => w.paidCents)).toEqual([900, 1500, 2000]);
  });

  it("only of wines of four stars or more with a known price", () => {
    const { list, paid } = priced([10, 20, 30, 40, 50, 60]);
    const poor = tasted({ score: 7 });
    paid.set(poor.vintageId, 1);
    expect(bestValue([...list, poor, tasted({})], paid).map((w) => w.paidCents)).toEqual([
      10, 20, 30,
    ]);
  });

  it("nothing until six such wines have a price: with three, the dearest would be among them", () => {
    for (const prices of [
      [10, 20, 30],
      [10, 20, 30, 40, 50],
    ]) {
      const { list, paid } = priced(prices);
      expect(bestValue(list, paid)).toEqual([]);
    }
  });
});
