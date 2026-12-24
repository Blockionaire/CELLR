import { describe, expect, it } from "vitest";
import type { CellarItem, WineType } from "../cellar";
import { assessDrink, drinkStatus, drinkUrgency } from "../drink-window";
import { parseFood } from "../food/parse";
import { FOOD } from "../food/knowledge";
import { DISH_IDS, dishById, type DishId } from "../pairing";
import { assessPairing } from "../pairing-engine/assess";
import { WINE_KNOWLEDGE } from "../pairing-engine/knowledge";
import { readWine } from "../pairing-engine/wine";
import {
  DINNER_DISHES,
  DINNER_GROUPS,
  DINNER_LANGUAGES,
  dinnerMenu,
  findDishes,
  type DinnerLanguage,
} from "./dishes";
import { GRAPES, grapesOf, labelTaste, placeOf, type PairingWine } from "./grapes";
import { DINNER_PICKS, matchFood, pairDinner, readingOf, readTaste } from "./pair";

const wine = (
  type: WineType,
  name: string,
  region: string | null = null,
  countryCode: string | null = null,
  appellation: string | null = null,
): PairingWine => ({ type, name, region, countryCode, appellation });

const NOW = new Date("2026-12-24T12:00:00Z");
type Window = [from: number, until: number, source?: "estimate" | "ai" | "own"] | null;
let made = 0;
/** A wine in the cellar; by default at its best. */
function item(w: PairingWine, window: Window = [2024, 2032], extra: Partial<CellarItem> = {}) {
  const id = `v${++made}`;
  const status = assessDrink(
    drinkStatus(window && { from: window[0], until: window[1], source: window[2] ?? "ai" }, NOW),
  );
  return {
    vintageId: id,
    wineId: `w-${id}`,
    producer: "Domaine Fictif",
    wineName: w.name ?? "",
    type: w.type,
    year: 2020,
    region: w.region,
    appellation: w.appellation ?? null,
    countryCode: w.countryCode,
    count: 1,
    places: ["Rack"],
    unplaced: 0,
    image: null,
    favorite: false,
    rating: null,
    drink: {
      phase: status.phase,
      from: window?.[0] ?? null,
      until: window?.[1] ?? null,
      urgency: drinkUrgency(status),
      yearsUntilOpen: status.yearsUntilOpen,
      yearsLeft: status.yearsLeft,
      position: status.position,
      source: window?.[2] ?? "ai",
      reliable: status.reliable,
      uncertain: status.uncertain,
    },
    ...extra,
  } satisfies CellarItem;
}

const barolo = wine("red", "Barolo", "Piedmont", "IT", "Barolo");
const bordeaux = wine("red", "Grand Vin", "Bordeaux", "FR", "Pauillac");
const malbec = wine("red", "Malbec", "Mendoza", "AR");
const chablis = wine("white", "Chablis", "Burgundy", "FR", "Chablis");
const sancerre = wine("white", "Les Caillottes", "Loire", "FR", "Sancerre");
const pinot = wine("red", "Gevrey-Chambertin", "Burgundy", "FR");
const sauternes = wine("dessert", "Sauternes", "Bordeaux", "FR");
const champagne = wine("sparkling", "Brut", "Champagne", "FR");
const morgon = wine("red", "Morgon", "Beaujolais", "FR");
const meursault = wine("white", "Meursault", "Burgundy", "FR");
const rieslingDry = wine("white", "Riesling Trocken", "Rheingau", "DE");
const kabinett = wine("white", "Riesling Kabinett", "Mosel", "DE");
const tawny = wine("fortified", "Tawny Port", "Douro", "PT");
const fino = wine("fortified", "Fino", "Jerez", "ES");
const unknownRed = wine("red", "Huiswijn");

const match = (w: PairingWine, dish: DishId) => matchFood(w, dishById(dish)!);
const names = (w: PairingWine) => grapesOf(w).map((g) => g.name);

describe("the dishes in words", () => {
  it("all 46 have a name, a tip and search words in both languages, and grapes the table knows", () => {
    expect(Object.keys(DINNER_DISHES).sort()).toEqual([...DISH_IDS].sort());
    expect(DISH_IDS).toHaveLength(46);
    const known = new Set(GRAPES.map((g) => g.name));
    for (const id of DISH_IDS) {
      const d = DINNER_DISHES[id];
      expect(
        d.grapes.filter((g) => !known.has(g)),
        id,
      ).toEqual([]);
      for (const lang of DINNER_LANGUAGES) {
        expect(d[lang].name.length, id).toBeGreaterThan(2);
        // It has to fit on a button and on two lines of a phone.
        expect(d[lang].name.length, id).toBeLessThanOrEqual(32);
        expect(d[lang].tip, id).toMatch(/[.!?]$/);
        expect(d[lang].tip.length, id).toBeLessThanOrEqual(110);
        expect(d[lang].tip, id).not.toMatch(/[—–]/);
      }
    }
    for (const lang of DINNER_LANGUAGES)
      expect(new Set(DISH_IDS.map((id) => DINNER_DISHES[id][lang].name)).size).toBe(46);
  });

  it("never speaks of allergies or health, and never urges anyone to drink", () => {
    const text = JSON.stringify(DINNER_DISHES).toLowerCase();
    for (const word of ["allerg", "health", "gezond", "gluten", "sulphite", "sulfiet", "medic"])
      expect(text).not.toContain(word);
    for (const word of ["another glass", "drink more", "drink meer", "nog een glas", "cheers"])
      expect(text).not.toContain(word);
  });

  it("the menu holds every dish once, under a named group", () => {
    const menu = dinnerMenu();
    expect(menu.flatMap((g) => g.dishes.map((d) => d.id)).sort()).toEqual([...DISH_IDS].sort());
    for (const { group } of menu)
      for (const lang of DINNER_LANGUAGES) expect(DINNER_GROUPS[group][lang]).toBeTruthy();
  });
});

describe("finding a dish", () => {
  const first = (query: string, lang: DinnerLanguage = "en") => findDishes(query, lang)[0]?.id;
  it.each([
    ["steak", "steak"],
    ["entrecote", "steak"],
    ["spag", "pasta-tomato"],
    ["salmon", "oily-fish"],
    ["mussels", "shellfish"],
    ["apple pie", "fruit-tart"],
    ["cheeseburger", "burger"],
  ] as const)("%s", (query, dish) => {
    expect(first(query)).toBe(dish);
  });
  it.each([
    ["biefstuk", "steak"],
    ["boerenkool", undefined],
    ["zalm", "oily-fish"],
    ["mosselen", "shellfish"],
    ["draadjesvlees", "stew"],
    ["crème brulee", "custard"],
    ["kaasfondue", "soft-cheese"],
    ["bitterballen", "fries"],
  ] as const)("in Dutch: %s", (query, dish) => {
    expect(first(query, "nl")).toBe(dish);
  });
  it("puts a dish called that before one that only leads there, and knows both languages", () => {
    expect(first("curry")).toBe("curry");
    expect(first("vis", "nl")).toBe("white-fish");
    expect(first("biefstuk", "en")).toBe("steak");
    expect(first("gerookte zalm", "nl")).toBe("smoked-fish");
  });
  it("gives nothing for nothing, and for what it does not know", () => {
    expect(findDishes("  ", "en")).toEqual([]);
    expect(findDishes("xyzzy", "en")).toEqual([]);
  });
});

describe("what a wine's record says", () => {
  it("reads the grape from the name, else from a place known for one", () => {
    expect(names(malbec)).toEqual(["Malbec"]);
    expect(names(sancerre)).toEqual(["Sauvignon Blanc"]);
    expect(names(bordeaux)).toEqual(["Cabernet Sauvignon"]);
    expect(names(wine("red", "Cabernet Franc", "Loire"))).toEqual(["Cabernet Franc"]);
    expect(names(wine("red", "Cabernet Sauvignon Merlot", "Maipo", "CL")).sort()).toEqual([
      "Cabernet Sauvignon",
      "Merlot",
    ]);
    expect(names(wine("red", "Spätburgunder", "Pfalz", "DE"))).toEqual(["Pinot Noir"]);
    expect(names(unknownRed)).toEqual([]);
  });
  it("does not take a place for a grape, or one country's wine for another's", () => {
    expect(names(wine("red", "Vino Nobile di Montepulciano", "Tuscany", "IT"))).toEqual([
      "Sangiovese",
    ]);
    expect(names(wine("red", "Montepulciano d'Abruzzo", "Abruzzo", "IT"))).toEqual([
      "Montepulciano",
    ]);
    expect(names(wine("red", "Concha y Toro", "Maipo", "CL"))).toEqual([]);
    expect(names(wine("red", "Concha y Toro"))).toEqual([]);
    expect(names(wine("red", "Tinto", "Toro"))).toEqual(["Tempranillo"]);
    // A red from the Sancerre hills is Pinot Noir.
    expect(names(wine("red", "Sancerre Rouge", "Loire", "FR"))).toEqual(["Pinot Noir"]);
  });
  it("knows dry from sweet by the label", () => {
    expect(labelTaste(wine("white", "Riesling Trocken")).sweetness).toBeLessThan(1);
    expect(labelTaste(wine("white", "Riesling Kabinett")).sweetness).toBe(2);
    expect(labelTaste(wine("white", "Vouvray Demi-Sec")).sweetness).toBe(2);
    expect(labelTaste(wine("white", "Vouvray Sec")).sweetness).toBeLessThan(1);
    expect(readTaste(wine("fortified", "Fino", "Jerez", "ES")).taste.sweetness).toBe(0);
    expect(readTaste(wine("fortified", "Pedro Ximénez", "Jerez", "ES")).taste.sweetness).toBe(4.5);
    expect(readTaste(wine("sparkling", "Moscato d'Asti", "Piedmont", "IT")).taste.sweetness).toBe(
      4,
    );
  });
  it("names a region only where the record does", () => {
    const place = (w: PairingWine) => placeOf(w, grapesOf(w));
    expect(place(wine("red", "Pinot Noir", "Oregon", "US"))).toBeNull();
    expect(place(wine("red", "Cabernet", "Napa Valley", "US"))).toBe("california");
    expect(place(wine("red", "Spätburgunder", "Pfalz", "DE"))).toBeNull();
    expect(place(wine("white", "Riesling", "Pfalz", "DE"))).toBe("riesling");
    expect(place(wine("red", "Tinto", "Douro", "PT"))).toBe("portugal");
    expect(place(wine("red", "Rosso", null, "IT"))).toBeNull();
  });
  it("says what its reading rests on", () => {
    expect(readTaste(barolo).knowledge).toBe("known");
    expect(readTaste(wine("red", "Rosso", null, "IT")).knowledge).toBe("country");
    expect(readTaste(unknownRed).knowledge).toBe("colour");
  });
});

describe("food and wine", () => {
  it.each([
    ["steak", malbec],
    ["lamb", bordeaux],
    ["mushrooms", barolo],
    ["duck", pinot],
    ["goat-cheese", sancerre],
    ["white-fish", chablis],
    ["oily-fish", chablis],
    ["soft-cheese", champagne],
    ["blue-cheese", sauternes],
    ["hard-cheese", wine("fortified", "Tawny Port", "Douro", "PT")],
    ["oily-fish", pinot],
    ["pasta-tomato", wine("red", "Chianti Classico", "Tuscany", "IT")],
    ["thai", wine("white", "Riesling Kabinett", "Mosel", "DE")],
    ["nuts", wine("fortified", "Amontillado", "Jerez", "ES")],
    ["ice-cream", wine("sparkling", "Moscato d'Asti", "Piedmont", "IT")],
  ] as const)("%s: the classic is a great match and says why", (dish, w) => {
    const m = match(w, dish);
    expect(m.level).toBe("great");
    expect(["grape", "region"]).toContain(m.reasons[0]!.code);
    expect(m.reasons.length).toBeLessThanOrEqual(3);
  });

  it.each([
    ["white-fish", barolo, "tannin-clash"],
    ["sushi", bordeaux, "tannin-clash"],
    ["spicy", barolo, "tannin-clash"],
    ["fruit-tart", chablis, "too-dry"],
    ["ice-cream", champagne, "too-dry"],
    ["chocolate", malbec, "too-dry"],
    ["steak", sauternes, "too-sweet"],
  ] as const)("%s: what goes wrong is not offered, and is named", (dish, w, caution) => {
    const m = match(w, dish);
    expect(m.level).toBeNull();
    expect(m.cautions).toContain(caution);
  });

  /** What each tip names, in a wine as it is recorded. A tip that names no wine is not here. */
  const TIPS: ReadonlyArray<readonly [DishId, readonly PairingWine[]]> = [
    ["steak", [bordeaux]],
    ["stew", [wine("red", "Châteauneuf-du-Pape", "Rhône", "FR")]],
    ["lamb", [wine("red", "Crozes-Hermitage", "Rhône", "FR"), bordeaux]],
    ["barbecue", [wine("red", "Zinfandel", "Lodi", "US")]],
    ["burger", [wine("red", "Merlot", "Maipo", "CL")]],
    ["charcuterie", [morgon, wine("red", "Barbera d'Asti", "Piedmont", "IT")]],
    ["chicken", [meursault, pinot, morgon]],
    ["pork", [meursault, wine("white", "Vouvray", "Loire", "FR"), pinot, morgon]],
    ["pork-belly", [wine("white", "Vouvray", "Loire", "FR"), rieslingDry]],
    ["oily-fish", [pinot, wine("red", "Pinot Noir", "Oregon", "US")]],
    ["shellfish", [wine("white", "Muscadet", "Loire", "FR"), champagne]],
    ["smoked-fish", [kabinett]],
    ["fish-soup", [wine("rose", "Rosé", "Provence", "FR")]],
    ["ragu", [wine("red", "Chianti Classico", "Tuscany", "IT")]],
    ["risotto", [meursault]],
    ["pizza", [wine("red", "Chianti", "Tuscany", "IT")]],
    ["mushrooms", [barolo]],
    ["quiche", [wine("white", "Pinot Blanc", "Alsace", "FR")]],
    ["sushi", [rieslingDry, kabinett]],
    ["thai", [kabinett]],
    ["hard-cheese", [tawny, wine("fortified", "LBV Port", "Douro", "PT")]],
    ["soft-cheese", [champagne]],
    ["blue-cheese", [sauternes, tawny]],
    ["goat-cheese", [sancerre]],
    [
      "fruit-tart",
      [
        wine("dessert", "Coteaux du Layon", "Loire", "FR"),
        wine("dessert", "Riesling Auslese", "Mosel", "DE"),
      ],
    ],
    ["custard", [sauternes, wine("fortified", "Pedro Ximénez", "Jerez", "ES")]],
    ["ice-cream", [wine("sparkling", "Moscato d'Asti", "Piedmont", "IT")]],
    ["aperitif", [fino]],
    ["nuts", [wine("fortified", "Amontillado", "Jerez", "ES"), tawny]],
    ["fries", [champagne, wine("sparkling", "Prosecco", "Veneto", "IT")]],
    ["soup", [fino]],
    ["eggs", [chablis, champagne]],
    ["spicy", [kabinett]],
  ];
  it.each(TIPS)("%s: every wine its tip names is at least a good match", (dish, wines) => {
    for (const w of wines) {
      const m = match(w, dish);
      expect(["great", "good"], `${w.name}: ${m.score} ${m.cautions.join()}`).toContain(m.level);
    }
  });

  it("nothing on the card contradicts the tip above it", () => {
    expect(match(meursault, "pork").cautions).not.toContain("unusual-colour");
    expect(match(wine("white", "Riesling Trocken", null, "DE"), "pork").cautions).not.toContain(
      "unusual-colour",
    );
    expect(match(fino, "aperitif").cautions).toEqual([]);
    expect(match(tawny, "hard-cheese").cautions).not.toContain("too-sweet");
  });

  it("sweet wine is kept from oysters, white fish, salad and sushi, and a touch of it stays with Thai", () => {
    const auslese = wine("white", "Riesling Auslese", "Mosel", "DE");
    for (const dish of ["shellfish", "white-fish", "salad", "sushi"] as const)
      for (const w of [auslese, sauternes]) expect(match(w, dish).level, dish).toBeNull();
    expect(match(kabinett, "thai").level).toBe("great");
    expect(["great", "good"]).not.toContain(match(sauternes, "chocolate").level);
  });

  it("an Auslese recorded as a white wine is a dessert wine beside a dessert, as the tip says", () => {
    const auslese = match(wine("white", "Riesling Auslese", "Mosel", "DE"), "fruit-tart");
    expect(auslese.level).toBe("great");
    expect(auslese.cautions).toEqual([]);
  });

  it("nuts are no dessert: nothing is said of sweetness, and tawny does not stand below PX", () => {
    const px = match(wine("fortified", "Pedro Ximénez", "Jerez", "ES"), "nuts");
    const port = match(tawny, "nuts");
    for (const m of [px, port, match(kabinett, "nuts")])
      for (const code of ["sweetness", "salty", "off-dry"])
        expect(m.reasons.map((r) => r.code)).not.toContain(code);
    expect([port.level, px.level]).toEqual(["good", "good"]);
    expect(port.score).toBeGreaterThanOrEqual(px.score);
  });

  it.each(["charcuterie", "roasted-veg", "veggie-burger", "pulses"] as const)(
    "%s: a Châteauneuf-du-Pape is no great match, and its card says why",
    (dish) => {
      const m = match(wine("red", "Châteauneuf-du-Pape", "Rhône", "FR"), dish);
      expect(m.level).toBe("good");
      expect(m.cautions).toContain("too-heavy");
    },
  );

  it("a region is only given as a reason for the wine it is known for", () => {
    const region = (w: PairingWine, dish: DishId) =>
      match(w, dish).reasons.some((r) => r.code === "region");
    expect(region(malbec, "steak")).toBe(true);
    expect(region(wine("red", "Pinot Noir", "Patagonia", "AR"), "steak")).toBe(false);
    expect(region(wine("white", "Chardonnay", "Sonoma", "US"), "spicy")).toBe(false);
  });

  it("a region is only classic in a colour that suits: red Burgundy is not, with cod", () => {
    expect(match(pinot, "white-fish").reasons.map((r) => r.code)).not.toContain("region");
    expect(match(chablis, "white-fish").reasons.map((r) => r.code)).toContain("region");
  });

  it("a sturdy red is not 'good' with everything any more", () => {
    const amarone = wine("red", "Amarone della Valpolicella", "Veneto", "IT");
    for (const dish of ["chicken", "charcuterie", "pizza", "festive-bird"] as const)
      expect([null, "could-work"], dish).toContain(match(amarone, dish).level);
    expect(match(amarone, "stew").level).toMatch(/great|good/);
  });

  it("claims nothing about the taste of a wine it does not know", () => {
    for (const w of [unknownRed, wine("red", "Rosso", null, "IT")])
      for (const id of DISH_IDS) {
        const match = matchFood(w, dishById(id)!);
        if (match.level === null) continue;
        expect(match.reasons.filter((r) => r.code !== "colour")).toEqual([]);
        expect(match.cautions.filter((c) => c !== "unusual-colour")).toEqual([]);
      }
    // that a dessert wine is sweet is in its kind
    const sweet = matchFood(wine("dessert", "Huiswijn"), dishById("blue-cheese")!);
    expect(sweet.reasons.map((r) => r.code)).toContain("salty");
  });

  it("says what holds a wine back that only could work", () => {
    const white = match(sancerre, "pizza");
    expect(white.level).toBe("could-work");
    expect(white.cautions).toEqual(["no-classic"]);
  });

  it("vouches for no wine it knows by colour alone, and never calls a country a great match", () => {
    for (const dish of DISH_IDS)
      for (const type of ["red", "white", "rose", "sparkling", "orange"] as const) {
        expect([null, "could-work"]).toContain(match(wine(type, "Huiswijn"), dish).level);
        expect(match(wine(type, "Huiswijn", null, "FR"), dish).level).not.toBe("great");
      }
    expect(match(unknownRed, "steak").level).toBe("could-work");
  });

  it.each([
    ["Argentina", "AR"],
    ["Argentinië", "AR"],
    ["Greece", "GR"],
    ["Ελλάδα", "GR"],
    ["Österreich", "AT"],
    ["South Africa", "ZA"],
    ["Zuid-Afrika", "ZA"],
    ["Portugal", "PT"],
    [" ", "AR"],
    ["Onbekend", "CL"],
    ["Unknown", "AU"],
    ["n/a", "NZ"],
  ])("a region or appellation %j says no more than its country (%s)", (text, country) => {
    for (const w of [
      wine("red", "Huiswijn", text, country),
      { ...wine("red", "Huiswijn", null, country), appellation: text },
    ]) {
      expect(placeOf(w, [])).toBeNull();
      expect(readTaste(w).knowledge).toBe("country");
      for (const dish of DISH_IDS) {
        const m = match(w, dish);
        expect(m.level, dish).not.toBe("great");
        expect(m.reasons.map((r) => r.code).filter((c) => c !== "colour")).toEqual([]);
      }
    }
    // beside the country's name a real region still counts
    expect(
      placeOf({ ...wine("red", "Malbec", "Argentina", "AR"), appellation: "Mendoza" }, []),
    ).toBe("argentina");
  });

  it("a region that is not known, without a country, leaves only the colour", () => {
    for (const text of ["Onbekend", "Unknown", "n/a", " "])
      expect(readTaste(wine("red", "Huiswijn", text)).knowledge).toBe("colour");
  });

  it.each(["AT", "GR", "PT", "AR", "CL", "AU", "NZ", "ZA", "LB", "US"])(
    "%s alone is only a country: never great, and no region is named",
    (country) => {
      const known = [
        wine("red", "Huiswijn", null, country),
        wine("white", "Huiswijn", null, country),
      ];
      // a region that tells us nothing is no more than that
      if (country === "US")
        known.push(
          wine("red", "Reserve", "Virginia", "US"),
          wine("white", "Estate", "Texas", "US"),
        );
      for (const w of known) {
        expect(readTaste(w).knowledge).toBe("country");
        expect(placeOf(w, [])).toBeNull();
        for (const dish of DISH_IDS) {
          const m = match(w, dish);
          expect(m.level, dish).not.toBe("great");
          expect(m.reasons.map((r) => r.code).filter((c) => c !== "colour")).toEqual([]);
        }
      }
    },
  );

  it("the newer engine, as a second opinion, sees no hard clash in any great match", () => {
    const wines = [barolo, bordeaux, malbec, chablis, sancerre, pinot, sauternes, champagne].concat(
      wine("red", "Morgon", "Beaujolais", "FR"),
      wine("red", "Rioja Reserva", "Rioja", "ES"),
      wine("red", "Primitivo di Manduria", "Puglia", "IT"),
      wine("red", "Shiraz", "Barossa Valley", "AU"),
      wine("white", "Riesling Trocken", "Rheingau", "DE"),
      wine("white", "Gewurztraminer", "Alsace", "FR"),
      wine("white", "Condrieu", "Rhône", "FR"),
      wine("rose", "Rosé", "Provence", "FR"),
      wine("sparkling", "Prosecco Extra Dry", "Veneto", "IT"),
      wine("fortified", "Tawny Port", "Douro", "PT"),
      wine("fortified", "Fino", "Jerez", "ES"),
    );
    const clashes: string[] = [];
    for (const id of DISH_IDS) {
      const food = parseFood(DINNER_DISHES[id].en.name, FOOD);
      if (food.main === null) continue;
      for (const w of wines)
        if (match(w, id).level === "great") {
          const reading = readWine({ ...w, appellation: w.appellation ?? null }, WINE_KNOWLEDGE);
          const clash = assessPairing(food, { ...reading, type: w.type }).clash;
          if (clash) clashes.push(`${id}: ${w.name}: ${clash}`);
        }
    }
    expect(clashes).toEqual([]);
  });
});

describe("the best bottles of a cellar", () => {
  const ids = (list: ReadonlyArray<{ item: CellarItem }>) => list.map((p) => p.item.vintageId);

  it("puts what suits best first, and leaves out what does not", () => {
    const a = item(malbec);
    const b = item(pinot);
    const c = item(chablis);
    const answer = pairDinner([c, b, a], "steak");
    expect(ids(answer.picks)[0]).toBe(a.vintageId);
    expect(ids(answer.picks)).not.toContain(c.vintageId);
    expect(answer.considered).toBe(3);
  });

  it("between equal matches, opens the one at its best before one that can wait, and before one past it", () => {
    const early = item(malbec, [2026, 2040]);
    const best = item(malbec, [2024, 2032]);
    const past = item(malbec, [2012, 2020]);
    const answer = pairDinner([past, early, best], "steak");
    expect(ids(answer.picks)).toEqual([best.vintageId, early.vintageId, past.vintageId]);
    expect(answer.picks.map((p) => p.ripeness)).toEqual(["best", "early", "past"]);
    // Past its best is never a sure thing.
    expect(answer.picks[2]!.level).toBe("could-work");
  });

  it("never offers a bottle that is still too young, and says it is there", () => {
    const young = item(barolo, [2030, 2045]);
    const answer = pairDinner([young, item(unknownRed)], "mushrooms");
    expect(ids(answer.picks)).not.toContain(young.vintageId);
    expect(answer.setAside).toMatchObject([{ why: "young", item: { vintageId: young.vintageId } }]);
  });

  it("does not claim that a bottle is past its best when only the rough table says so", () => {
    const guess = item(malbec, [2012, 2020, "estimate"]);
    const [pick] = pairDinner([guess], "steak").picks;
    expect(pick).toMatchObject({ ripeness: "maybe-past", level: "great" });
    expect(pairDinner([item(malbec, null)], "steak").picks[0]!.ripeness).toBe("unknown");
    // late in a guessed window, and not beyond it: nothing is said
    const late = item(malbec, [2017, 2028, "estimate"]);
    expect(late.drink.uncertain).toBe(true);
    expect(pairDinner([late], "steak").picks[0]!.ripeness).toBe("unknown");
  });

  it("counts wines, not vintages, and only those with a bottle", () => {
    const [a, b, gone] = [item(malbec), item(malbec), item(malbec, undefined, { count: 0 })];
    expect(pairDinner([a!, { ...b!, wineId: a!.wineId }, gone!], "steak").considered).toBe(1);
  });

  it("reads each wine once, whatever is asked next", () => {
    const one = item(malbec);
    pairDinner([one], "steak");
    expect(readingOf(one)).toBe(readingOf(one));
    // a changed wine is another object, and is read again
    expect(readingOf({ ...one, wineName: "Pinot Noir" }).grapes[0]!.name).toBe("Pinot Noir");
  });

  it("sets aside a wine of which every bottle is kept, and offers one with a bottle to spare", () => {
    const kept = { count: 1, title: "Birthday", on: null };
    const all = item(malbec, undefined, { reserved: kept });
    const some = item(malbec, undefined, { count: 2, reserved: kept });
    const answer = pairDinner([all, some], "steak");
    expect(ids(answer.picks)).toEqual([some.vintageId]);
    expect(answer.setAside).toMatchObject([{ why: "reserved" }]);
  });

  it("shows one vintage per wine and no more than a handful", () => {
    const same = [item(malbec), item(malbec, [2027, 2040])].map((i) => ({ ...i, wineId: "one" }));
    expect(pairDinner(same, "steak").picks).toHaveLength(1);
    const many = Array.from({ length: 12 }, () => item(malbec));
    expect(pairDinner(many, "steak").picks).toHaveLength(DINNER_PICKS);
  });

  it("says plainly that nothing suits", () => {
    const answer = pairDinner([item(barolo), item(bordeaux)], "sushi");
    expect(answer.picks).toEqual([]);
    expect(answer.setAside).toEqual([]);
    expect(answer.considered).toBe(2);
    expect(pairDinner([], "steak")).toMatchObject({ picks: [], considered: 0 });
  });
});
