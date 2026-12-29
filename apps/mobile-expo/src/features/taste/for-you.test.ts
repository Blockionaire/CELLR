import {
  buildTasteProfile,
  NO_PREFERENCES,
  ratingInsights,
  suitsTaste,
  wishedWines,
  type CellarItem,
  type TasteTasting,
  type WishlistItem,
} from "@cellr/domain";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import { starsAloud } from "../../i18n/stars";
import { choiceOfLink, linkOf, linkTo } from "../cellar/link";
import { isNarrowed, searchIndex, START, visibleItems } from "../cellar/list";
import type { Translate } from "../places/copy";
import { firstWish } from "../wishlist/card";
import { nearlyLine, reasonLine } from "./copy";

const translator = (locale: Locale): Translate =>
  createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  }) as unknown as Translate;
const en = translator("en");
const nl = translator("nl");
const source = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8").replace(/\s+/g, " ");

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
const wine = (over: Partial<CellarItem>) =>
  ({
    vintageId: "x",
    wineId: "x",
    producer: "Domaine Fictif",
    wineName: "Alpha",
    type: "red",
    year: 2019,
    region: "Rioja",
    countryCode: "ES",
    count: 1,
    places: [],
    favorite: false,
    drink: { phase: "ready", urgency: 5 },
    ...over,
  }) as CellarItem;

const wishedAs = (wineId: string) =>
  ({
    id: `wish-${wineId}`,
    wineId,
    producer: "Domaine Fictif",
    wineName: wineId,
    type: "red",
    region: "Rioja",
    countryCode: "ES",
    grapes: [],
    year: null,
    maxPriceCents: null,
    note: null,
    inCellar: 0,
    addedAt: "2026-12-01T10:00:00Z",
  }) as WishlistItem;

describe("from a favourite to its wines in the cellar", () => {
  const items = [
    wine({ vintageId: "red-rioja" }),
    wine({ vintageId: "white-rioja", type: "white" }),
    wine({ vintageId: "jura", region: "Jura" }),
  ];
  const opened = (link: { find?: string; kind?: string }) => {
    const choice = choiceOfLink(link);
    if (!choice) throw new Error("nothing asked");
    return visibleItems(
      items,
      searchIndex(items, () => null),
      choice,
    ).map((item) => item.vintageId);
  };

  it("a region over everything finds it in every kind; on a kind's own page only in that kind", () => {
    expect(opened(linkOf("region", "Rioja", null)).sort()).toEqual(["red-rioja", "white-rioja"]);
    expect(opened(linkOf("region", "Rioja", "white"))).toEqual(["white-rioja"]);
  });

  it("a kind of wine is a filter, not a search for the word", () => {
    expect(linkOf("style", "white", null)).toEqual({ kind: "white" });
    expect(opened(linkOf("style", "white", null))).toEqual(["white-rioja"]);
  });

  const cellar = (list: CellarItem[]) => ({ items: list, index: searchIndex(list, () => null) });

  it("is offered only when there is something to see there", () => {
    expect(linkTo(cellar(items), "region", "rioja", null)).toEqual({ find: "rioja" });
    expect(linkTo(cellar(items), "region", "Jura", "white")).toBeNull();
    expect(linkTo(cellar(items), "producer", "Somebody else", null)).toBeNull();
    expect(linkTo(cellar([]), "style", "red", null)).toBeNull();
  });

  it("not for a favourite of which every bottle is finished", () => {
    const finished = wine({ vintageId: "gone", region: "Mosel", type: "white", count: 0 });
    const list = cellar([wine({}), finished]);
    expect(linkTo(list, "region", "Mosel", null)).toBeNull();
    expect(linkTo(list, "style", "white", null)).toBeNull();
    expect(linkTo(cellar([finished, wine({ region: "Mosel" })]), "region", "Mosel", null)).toEqual({
      find: "Mosel",
    });
  });

  it("what it opens is never empty, also for names with accents and signs", () => {
    const names = ["Château d'Yquem", "J.J. Prüm", "Côtes-du-Rhône", "Moët & Chandon"];
    const list = cellar(names.map((region, i) => wine({ vintageId: `n${i}`, region })));
    for (const [i, name] of names.entries()) {
      const link = linkTo(list, "region", name, null);
      if (!link) throw new Error(name);
      const found = visibleItems(list.items, list.index, choiceOfLink(link)!);
      expect(found.map((item) => item.vintageId)).toContain(`n${i}`);
    }
  });

  it("an address that asks nothing, or something unknown, changes nothing", () => {
    expect(choiceOfLink({})).toBeNull();
    expect(choiceOfLink({ find: "  ", kind: "purple" })).toBeNull();
  });

  it("replaces an earlier search and its filters whole", () => {
    const choice = choiceOfLink({ find: "Rioja" })!;
    expect(choice).toEqual({ ...START, query: "Rioja" });
    expect(isNarrowed(choice)).toBe(true);
  });

  it("the Cellar takes it once and then clears the address, so a search typed later is not replaced", () => {
    const screen = source("../cellar/cellar-screen.tsx");
    expect(screen).toContain("if (asked !== taken) { setTaken(asked);");
    expect(screen).toContain("router.setParams({ find: undefined, kind: undefined })");
  });
});

describe("why a wine suits my taste", () => {
  const view = buildTasteProfile(
    [
      tasted({ region: "Rioja" }),
      tasted({ region: "Rioja" }),
      tasted({ region: "Rioja" }),
      tasted({ region: "Jura" }),
      tasted({ region: "Jura" }),
    ],
    NO_PREFERENCES,
  );

  it("is said with my own stars and how many wines are behind them, in both languages", () => {
    const reason = suitsTaste(view, wine({}))!;
    expect(reasonLine(en, reason)).toBe("Rioja: 4.5★ from you, over 3 wines");
    expect(reasonLine(nl, reason)).toBe("Rioja: 4,5★ van jou, over 3 wijnen");
    // and as VoiceOver reads it
    expect(starsAloud(en, reasonLine(en, reason))).toBe("Rioja: 4.5 stars from you, over 3 wines");
    expect(starsAloud(nl, reasonLine(nl, reason))).toBe(
      "Rioja: 4,5 sterren van jou, over 3 wijnen",
    );
  });

  it("says what one more wine would make a favourite", () => {
    const [nearly] = view.overview.nearly!;
    expect(nearlyLine(en, nearly!)).toBe(
      "Jura: you rated 2 wines highly. One more you like and it is a favourite.",
    );
    expect(nearlyLine(nl, nearly!)).toBe(
      "Jura: je beoordeelde 2 wijnen hoog. Nog één die je lekker vindt en het is een favoriet.",
    );
  });

  it("is not said of a wish for a wine I rated low, on the list nor on its page", () => {
    const rated = buildTasteProfile(
      [
        ...["a", "b", "c"].map((wineId) => tasted({ wineId, region: "Rioja", score: 10 })),
        tasted({ wineId: "low", region: "Rioja", score: 4 }),
      ],
      NO_PREFERENCES,
    );
    const wishes = [wishedAs("low"), wishedAs("new")];
    const onTheList = wishedWines(wishes).filter((w) => suitsTaste(rated, firstWish(w)) !== null);
    expect(onTheList.map((w) => w.wineId)).toEqual(["new"]);
    const onItsPage = wishes.map((wish) => suitsTaste(rated, wish));
    expect(onItsPage).toEqual([null, expect.objectContaining({ key: "Rioja" })]);
  });

  it("is asked of the same wish on the list and on its page, so a grape counts on both", () => {
    expect(source("../wishlist/wishlist-screen.tsx")).toContain(
      "suitsTaste(taste, firstWish(wine))",
    );
    expect(source("../wishlist/wish-screen.tsx")).toContain("suitsTaste(taste.data, card.wish)");
    const loved = buildTasteProfile(
      ["a", "b", "c"].map((wineId) => tasted({ wineId, grapes: ["Nebbiolo"] })),
      NO_PREFERENCES,
    );
    const wish = { ...wishedAs("new"), region: "Elsewhere", grapes: ["Nebbiolo"] };
    const [onTheList] = wishedWines([wish]);
    expect(suitsTaste(loved, firstWish(onTheList!))).toMatchObject({ kind: "grape" });
  });

  it("stands on the wishlist's card and on the wish's page, for VoiceOver as well", () => {
    const card = source("../wishlist/wine-card.tsx");
    expect(card).toContain('suits ? t("mobile.mine.taste.suits") : null');
    expect(card).toContain("suits={suits}");
    const page = source("../wishlist/wish-screen.tsx");
    expect(page).toContain("starsAloud(t, reasonLine(t, suits))");
    expect(source("./for-you.tsx")).toContain("spoken={starsAloud(t, why)}");
  });
});

describe("the taste profile's own additions", () => {
  const screen = source("./taste-screen.tsx");
  const parts = source("./for-you.tsx");

  it("when the cellar or my ratings cannot be read, that is said, with a way to try again", () => {
    expect(screen).toContain('message={t("mobile.mine.taste.partFailed")}');
  });

  it("what stands out is the same on My ratings and here", () => {
    expect(source("../ratings/insights-card.tsx")).toContain("<StandsOut insights={i} t={t} />");
    expect(parts).toContain("<StandsOut insights={insights} t={t} />");
    expect(ratingInsights(buildTasteProfile([], NO_PREFERENCES), [])).toMatchObject({
      oftenVsBest: null,
      discovery: null,
      overTime: null,
    });
  });

  it("draws nothing for a server that does not know the new parts", () => {
    expect(screen).toContain("{section.favouriteProducers ? (");
    expect(parts).toContain("nearly = []");
    expect(parts).toContain("const { bestValue = [], currency } = data;");
  });
});
