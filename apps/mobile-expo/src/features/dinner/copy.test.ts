import type { CellarItem, DrinkPhase } from "@cellr/domain";
import { DISH_IDS } from "@cellr/domain";
import { DINNER_CAUTIONS, DINNER_DISHES, DINNER_LEVELS, pairDinner } from "@cellr/domain/dinner";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import { LOCALES, type Locale } from "../../i18n/locale";
import type { Translate } from "../places/copy";
import { asideText, dinnerLanguage, pickLabel, placeText, QUICK_DISHES, whyLines } from "./copy";

/** The real catalogue, failing on any missing or broken message, as the phone would show it. */
function translator(locale: Locale): Translate {
  return createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  }) as unknown as Translate;
}
const en = translator("en");
const nl = translator("nl");

const wine = (
  id: string,
  extra: Partial<CellarItem> = {},
  phase: DrinkPhase = "peak",
): CellarItem => ({
  vintageId: `v-${id}`,
  wineId: `w-${id}`,
  producer: "Domaine Fictif",
  wineName: "Malbec",
  type: "red",
  year: 2020,
  region: "Mendoza",
  countryCode: "AR",
  count: 1,
  places: ["Wine fridge"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: {
    phase,
    from: 2024,
    until: 2032,
    urgency: 0,
    yearsUntilOpen: null,
    yearsLeft: null,
    position: null,
    source: "ai",
    reliable: true,
    uncertain: false,
  },
  ...extra,
});

describe("dinner's words", () => {
  it("say which bottle, how well it suits, why, how ripe it is and where it lies", () => {
    const [pick] = pairDinner([wine("a")], "steak").picks;
    expect(pickLabel(en, pick!, "2020", true)).toBe(
      "First choice. Malbec 2020. Domaine Fictif. Great match. Malbec is a classic with this. " +
        "Mendoza is a classic choice here. Firm enough for a dish this rich. At its best now. In Wine fridge",
    );
    expect(pickLabel(nl, pick!, "2020", false)).toBe(
      "Malbec 2020. Domaine Fictif. Past heel goed. Malbec hoort hier van oudsher bij. " +
        "Mendoza is hier een klassieke keuze. Stevig genoeg voor zo'n rijk gerecht. Nu op zijn best. " +
        "Ligt in Wine fridge",
    );
  });

  it("say what is against a wine that only could work, and what we do not know of it", () => {
    const unknown = wine("b", { wineName: "Huiswijn", region: null, countryCode: null });
    const [pick] = pairDinner([unknown], "steak").picks;
    expect(pick!.level).toBe("could-work");
    expect(pickLabel(en, pick!, "2020", false)).toContain("We only know its colour.");
    // nothing is claimed about the taste of a wine we do not know
    expect(whyLines(en, pick!)).toEqual([
      { text: en("mobile.dinner.reason.colour"), against: false },
    ]);
    const heavy = wine("c", {
      wineName: "Cabernet Sauvignon",
      region: "Napa Valley",
      countryCode: "US",
    });
    const [other] = pairDinner([heavy], "chicken").picks;
    expect(whyLines(en, other!).at(-1)).toEqual({
      text: en("mobile.dinner.caution.tannin-firm"),
      against: true,
    });
  });

  it("say why a wine that suits is not for tonight", () => {
    const young = pairDinner([wine("d", {}, "young")], "steak");
    expect(young.picks).toEqual([]);
    expect(asideText(en, young.setAside[0]!)).toBe("Too young still: from 2024");
    const kept = pairDinner(
      [wine("e", { reserved: { count: 1, title: "Anna's birthday", on: null } })],
      "steak",
    );
    expect(asideText(nl, kept.setAside[0]!)).toBe("Bewaard voor Anna's birthday");
  });

  it("say where it lies, also when that is nowhere yet or in several places", () => {
    expect(placeText(en, { places: [], unplaced: 1 })).toBe("No place yet");
    expect(placeText(en, { places: ["Rack", "Box"], unplaced: 0 })).toBe(
      "In Rack and 1 other place",
    );
  });

  it.each(LOCALES)("exist for every level, objection, reason and state in %s", (locale) => {
    const t = translator(locale);
    for (const level of DINNER_LEVELS) expect(t(`mobile.dinner.level.${level}`)).toBeTruthy();
    for (const c of DINNER_CAUTIONS) expect(t(`mobile.dinner.caution.${c}`)).toBeTruthy();
    for (const r of ["tannin", "sweetness", "salty", "off-dry", "acidity", "body", "colour"])
      expect(t(`mobile.dinner.reason.${r}`)).toBeTruthy();
    for (const r of ["best", "soon", "early", "past", "maybe-past", "unknown"])
      expect(t(`mobile.dinner.ripeness.${r}`)).toBeTruthy();
    // Every dish with a cellar of every kind: no message is ever missing.
    const cellar = (
      ["red", "white", "rose", "sparkling", "dessert", "fortified", "orange"] as const
    ).flatMap((type) => [
      wine(`${type}1`, { type }),
      wine(`${type}2`, { type, wineName: "Huiswijn", region: null, countryCode: null }, "unknown"),
    ]);
    for (const dish of DISH_IDS)
      for (const pick of pairDinner(cellar, dish).picks)
        expect(pickLabel(t, pick, "2020", false)).not.toContain("mobile.");
  });

  it("offer known dishes on Home, in the app's language", () => {
    expect(QUICK_DISHES.filter((d) => !DISH_IDS.includes(d))).toEqual([]);
    expect(DINNER_DISHES[QUICK_DISHES[0]!][dinnerLanguage("nl")].name).toBe("Biefstuk");
    expect(dinnerLanguage("en")).toBe("en");
  });
});
