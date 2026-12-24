import type { CellarItem, DrinkPhase, HomeView, OpenedEntry, Reminder } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { SignedOutError } from "../../auth/tokens";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import { errorText } from "../places/copy";
import {
  figures,
  greeting,
  openedValue,
  openedWhen,
  pickWhy,
  ratingsLine,
  reminderText,
  spaceLine,
  todayLine,
  unplacedLine,
  type Translate,
} from "./copy";
import { homeModel, needsAttention, partOfDay, RECENTLY_ADDED_MAX, TO_OPEN_MAX } from "./model";
import { uncountedLine } from "../insights/copy";

/** The real catalogue, failing on any missing or broken message, as the phone would show it. */
function translator(locale: Locale): Translate {
  const t = createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  });
  return t as unknown as Translate;
}
const en = translator("en");
const nl = translator("nl");

const NOW = "2026-12-22T18:00:00.000Z";
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.parse(NOW) - days * DAY).toISOString();

function wine(id: string, phase: DrinkPhase = "peak", extra: Partial<CellarItem> = {}): CellarItem {
  return {
    vintageId: `v-${id}`,
    wineId: `w-${id}`,
    producer: `Producer ${id}`,
    wineName: `Wine ${id}`,
    type: "red",
    year: 2019,
    region: null,
    countryCode: "FR",
    count: 2,
    places: [],
    unplaced: 0,
    image: null,
    favorite: false,
    rating: null,
    drink: {
      phase,
      from: 2022,
      until: 2030,
      urgency: 0,
      yearsUntilOpen: null,
      yearsLeft: null,
      position: null,
      source: "estimate",
      reliable: true,
      uncertain: false,
    },
    ...extra,
  };
}

function opened(id: string, days: number, extra: Partial<OpenedEntry> = {}): OpenedEntry {
  return {
    bottleId: `b-${id}`,
    vintageId: `v-${id}`,
    producer: `Producer ${id}`,
    wineName: `Wine ${id}`,
    type: "red",
    year: 2018,
    openedAt: ago(days),
    myScore: null,
    rated: false,
    ...extra,
  };
}

function view(extra: Partial<HomeView> = {}): HomeView {
  return {
    generatedAt: NOW,
    bottleCount: 12,
    wineCount: 5,
    valueCents: 34_000,
    pricedCount: 12,
    currency: "EUR",
    capacity: 40,
    used: 28,
    unplaced: 0,
    recentlyAdded: [],
    drinkSoon: [],
    atPeak: [],
    recentlyOpened: [],
    tonight: [],
    ...extra,
  };
}

const reminder = (daysUntil: number): Reminder => ({
  bottleId: `r-${daysUntil}`,
  vintageId: "v-r",
  producer: "Producer R",
  wineName: "Wine R",
  year: 2015,
  title: "Our anniversary",
  on: "2026-12-25",
  daysUntil,
});

describe("what Home shows (the web's rules)", () => {
  it("an empty cellar: the way to the first bottle, and no lists of wines", () => {
    const model = homeModel(
      view({ bottleCount: 0, wineCount: 0, tonight: [wine("a")], recentlyAdded: [wine("a")] }),
      [],
    );
    expect(model.empty).toBe(true);
    expect(model.tonight).toEqual([]);
    expect(model.toOpen).toEqual([]);
    expect(model.recentlyAdded).toEqual([]);
    expect(needsAttention(model)).toBe(false);
  });

  it("the bottles to open: the pressing ones first, those at their best after, each once, at most eight", () => {
    const soon = [wine("a", "past"), wine("b", "ready")];
    const peak = [wine("b"), ...Array.from({ length: 9 }, (_, i) => wine(`p${i}`))];
    const model = homeModel(view({ drinkSoon: soon, atPeak: peak }), []);
    expect(model.toOpen.map((w) => w.vintageId).slice(0, 3)).toEqual(["v-a", "v-b", "v-p0"]);
    expect(model.toOpen).toHaveLength(TO_OPEN_MAX);
    expect(model.pastNote).toBe(true);
  });

  it("a single bottle to open that is already tonight's is not listed twice", () => {
    const a = wine("a");
    expect(homeModel(view({ atPeak: [a], tonight: [a] }), []).toOpen).toEqual([]);
    expect(homeModel(view({ atPeak: [a], tonight: [wine("b")] }), []).toOpen).toEqual([a]);
  });

  it("asks about a bottle opened in the last three days that has no word yet, and only then", () => {
    const fresh = opened("a", 1);
    const model = homeModel(
      view({ recentlyOpened: [opened("r", 0, { rated: true }), fresh, opened("old", 4)] }),
      [],
    );
    expect(model.attention.toRate).toEqual(fresh);
    expect(homeModel(view({ recentlyOpened: [opened("old", 4)] }), []).attention.toRate).toBeNull();
  });

  it("needs attention for a reminder or a bottle without a place; reminders that failed are left out", () => {
    expect(needsAttention(homeModel(view(), [reminder(2)]))).toBe(true);
    expect(needsAttention(homeModel(view({ unplaced: 3 }), null))).toBe(true);
    expect(homeModel(view(), null).attention.reminders).toEqual([]);
    expect(needsAttention(homeModel(view(), null))).toBe(false);
  });

  it("leads to my ratings once something was opened or rated, as the web does", () => {
    expect(homeModel(view(), []).ratings).toBeNull();
    expect(homeModel(view({ recentlyOpened: [opened("a", 9)] }), []).ratings).toEqual({
      wines: 0,
      average: null,
    });
    const myRatings = { wines: 4, average: 4 };
    expect(homeModel(view({ myRatings }), []).ratings).toEqual(myRatings);
  });

  it("shows a phone's share of the newest additions, the space only when there are places", () => {
    const added = Array.from({ length: 8 }, (_, i) => wine(`n${i}`));
    const model = homeModel(view({ recentlyAdded: added }), []);
    expect(model.recentlyAdded).toHaveLength(RECENTLY_ADDED_MAX);
    expect(model.space).toEqual({ used: 28, capacity: 40 });
    expect(homeModel(view({ capacity: 0, used: 0 }), []).space).toBeNull();
  });
});

describe("Home's words, in English and Dutch from the real catalogue", () => {
  it("greets by the phone's clock, with or without a name", () => {
    expect(partOfDay(9)).toBe("Morning");
    expect(partOfDay(12)).toBe("Afternoon");
    expect(partOfDay(18)).toBe("Evening");
    expect(greeting(en, "Sam", 20)).toBe("Good evening, Sam");
    expect(greeting(nl, null, 8)).toBe("Goedemorgen");
  });

  it("says the day, the figures and what was paid", () => {
    expect(todayLine("en", new Date(2026, 11, 22))).toContain("22");
    expect(figures(en, view(), "en")).toBe("12 bottles · 5 wines · €340 paid");
    expect(figures(nl, view({ bottleCount: 1, wineCount: 1, valueCents: null }), "nl")).toBe(
      "1 fles · 1 wijn",
    );
  });

  it("says which prices are not in what was paid: never added across currencies", () => {
    const mixed = view({ uncounted: [{ currency: "SEK", count: 2 }] });
    expect(figures(en, mixed, "en")).toBe(
      "12 bottles · 5 wines · €340 paid · 2 bottles priced in SEK are not included.",
    );
    expect(uncountedLine(nl, [{ currency: "GBP", count: 1 }])).toBe(
      "1 fles met een prijs in GBP telt niet mee.",
    );
    expect(uncountedLine(en, [])).toBeNull();
    expect(uncountedLine(en, undefined)).toBeNull();
  });

  it("says why tonight's bottle, when a reminder is and when a bottle was opened", () => {
    expect(pickWhy(en, wine("a", "peak", { count: 1 }))).toBe(
      "At its best · 2022–2030 · Your last bottle.",
    );
    expect(
      pickWhy(
        nl,
        wine("a", "unknown", {
          drink: { ...wine("x").drink, phase: "unknown", from: null, until: null },
        }),
      ),
    ).toBe("Je hebt er 2.");
    expect(reminderText(en, reminder(3))).toBe("In 3 days");
    expect(reminderText(nl, reminder(-1))).toBe("1 dag geleden");
    const now = Date.parse(NOW);
    expect(openedWhen(en, ago(0), now, "en")).toBe("today");
    expect(openedWhen(nl, ago(1), now, "nl")).toBe("gisteren");
    expect(openedWhen(en, ago(5), now, "en")).toBe("5 days ago");
    expect(openedWhen(en, ago(90), now, "en")).toMatch(/2026/);
  });

  it("says what I rated so far, or what the journal is for", () => {
    expect(ratingsLine(en, { wines: 4, average: 4 })).toBe("4 wines rated · average 4.0 ★");
    expect(ratingsLine(nl, { wines: 1, average: 3.5 })).toContain("3,5 ★");
    expect(ratingsLine(en, { wines: 0, average: null })).toMatch(/journal/);
  });

  it("says the stars given, or asks for them; the bottles without a place and the space", () => {
    expect(openedValue(en, opened("a", 1, { myScore: 8, rated: true }))).toBe("Rated 4.0 out of 5");
    expect(openedValue(nl, opened("a", 1))).toBe("Beoordeel");
    expect(openedValue(en, opened("a", 1, { rated: true }))).toBeUndefined();
    expect(unplacedLine(en, 1)).toBe("1 bottle without a place");
    expect(unplacedLine(nl, 3)).toBe("3 flessen zonder plek");
    expect(spaceLine(en, { used: 28, capacity: 40 })).toBe("28 of 40 spots taken");
  });

  it("words a failed read as the web does, and says nothing once the session is gone", () => {
    expect(errorText(en, new ApiError("NETWORK", "", true))).toBe(
      "We couldn't reach CELLR. Check your connection and try again.",
    );
    expect(errorText(nl, new SignedOutError())).toBeNull();
  });
});
