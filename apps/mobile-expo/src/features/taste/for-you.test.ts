import {
  buildTasteProfile,
  NO_PREFERENCES,
  ratingInsights,
  suitsTaste,
  type CellarItem,
  type TasteTasting,
} from "@cellr/domain";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import { choiceOfLink, inCellar, linkOf } from "../cellar/link";
import { isNarrowed, searchIndex, START, visibleItems } from "../cellar/list";
import type { Translate } from "../places/copy";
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
      searchIndex(items, () => null, undefined),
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

  it("is offered only when there is something to see there", () => {
    expect(inCellar(items, "region", "rioja", null)).toBe(true);
    expect(inCellar(items, "region", "Jura", "white")).toBe(false);
    expect(inCellar(items, "producer", "Somebody else", null)).toBe(false);
    expect(inCellar([], "style", "red", null)).toBe(false);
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
  });

  it("says what one more wine would make a favourite", () => {
    const [nearly] = view.overview.nearly!;
    expect(nearlyLine(en, nearly!)).toBe(
      "Jura: you rated 2 wines highly. One more and it is a favourite.",
    );
    expect(nearlyLine(nl, nearly!)).toBe(
      "Jura: je beoordeelde 2 wijnen hoog. Nog één en het is een favoriet.",
    );
  });

  it("stands on the wishlist's card and on the wish's page, for VoiceOver as well", () => {
    const card = source("../wishlist/wine-card.tsx");
    expect(card).toContain('suits ? t("mobile.mine.taste.suits") : null');
    expect(card).toContain("suits={suits}");
    const page = source("../wishlist/wish-screen.tsx");
    expect(page).toContain("grapes: card.wine.grapes");
    expect(page).toContain("reasonLine(t, suits)");
  });
});

describe("the taste profile's own additions", () => {
  const screen = source("./taste-screen.tsx");
  const parts = source("./for-you.tsx");

  it("what suits me is drawn once the cellar and my ratings are both known; a failure is said, with a way to try again", () => {
    expect(screen).toContain("{cellar.data && journal.data ? ( <InYourCellar");
    expect(screen).toContain('message={t("mobile.mine.taste.partFailed")}');
  });

  it("a wine I rated low is not offered", () => {
    expect(parts).toContain("ratedLow(entries)");
    expect(parts).toContain("!low.has(i.wineId)");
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
