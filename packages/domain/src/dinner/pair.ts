import type { CellarItem } from "../cellar";
import type { WineStyle } from "../drink-window";
import { dishById, wineProfile, type Dish, type DishId } from "../pairing";
import { DINNER_COLOURS, DINNER_DISHES } from "./dishes";
import {
  driesItsWhites,
  grapesOf,
  hasRegion,
  isHomeWine,
  labelTaste,
  placeOf,
  type Grape,
  type PairingWine,
  type Taste,
} from "./grapes";

/**
 * WHAT DO WE DRINK WITH DINNER, from your own cellar. The old Wijnkelder app's best idea, as arithmetic: a dish and
 * a wine get the same four numbers (body, tannin, acidity, sweetness), and the closer they are, the better the wine
 * suits. No model, no request, no cost; it runs on the phone from the cellar it already has.
 *
 * Three things are added to the old scoring:
 *  - what the record does not say is said: a wine known by its colour alone is never more than "could work";
 *  - what works against a wine counts (a dry wine with dessert, hard tannin with fish or chili), and is said;
 *  - ripeness: a bottle at its best goes first, one past its best goes down with a warning, and one that is still
 *    too young is never a pick: it is set aside with the year it opens.
 *
 * The score only puts wines in order. It is not shown: "82 out of 100" would claim a precision that is not there.
 */

export const DINNER_LEVELS = ["great", "good", "could-work"] as const;
export type DinnerLevel = (typeof DINNER_LEVELS)[number];

/** Why it suits, strongest first. */
export type DinnerReason =
  | { code: "grape"; grape: string }
  | { code: "region"; region: WineStyle }
  /** `sweetness` with a dessert, `salty` sweet against salt, `off-dry` a touch of it with a savoury dish. */
  | { code: "tannin" | "sweetness" | "salty" | "off-dry" | "acidity" | "body" | "colour" };

/** What is against it. The first two make a wine unsuitable, whatever else is true. */
export const DINNER_CAUTIONS = [
  "tannin-clash",
  "too-dry",
  "too-sweet",
  "tannin-firm",
  "too-light",
  "too-heavy",
  "low-acidity",
  "unusual-colour",
  "no-classic",
] as const;
export type DinnerCaution = (typeof DINNER_CAUTIONS)[number];

/**
 * What the answer rests on: the grape, a region whose style is known or the label (`known`), a country or a region
 * that tells us nothing (`country`), or the colour alone (`colour`).
 */
export type DinnerKnowledge = "known" | "country" | "colour";

/** Where the bottle stands in its window, as far as it may be said (see `assessDrink`). */
export type DinnerRipeness =
  "best" | "soon" | "early" | "young" | "past" | "maybe-past" | "unknown";

export interface FoodMatch {
  /** 0–100, for order only. */
  score: number;
  /** null: it does not suit. */
  level: DinnerLevel | null;
  reasons: DinnerReason[];
  cautions: DinnerCaution[];
  knowledge: DinnerKnowledge;
}

export interface DinnerPick extends Omit<FoodMatch, "level"> {
  item: CellarItem;
  level: DinnerLevel;
  ripeness: DinnerRipeness;
}

/** A wine that suits the dish and is still not offered: too young, or every bottle is kept for an occasion. */
export interface DinnerSetAside extends DinnerPick {
  why: "young" | "reserved";
}

export interface DinnerAnswer {
  dish: DishId;
  /** Best first; at most `DINNER_PICKS`, one per wine. Empty when nothing suits. */
  picks: DinnerPick[];
  setAside: DinnerSetAside[];
  /** How many different wines with a bottle in the cellar were looked at. */
  considered: number;
}

export const DINNER_PICKS = 5;
export const DINNER_SET_ASIDE = 3;

/** From these scores on. A wine with nothing against it and the right colour scores in the eighties. */
export const GREAT_FROM = 86;
/** A match nobody calls a classic has to be closer than that to be called great. */
const GREAT_UNPROVEN = 90;
export const GOOD_FROM = 75;
export const COULD_WORK_FROM = 62;

/** How much is said for a colour a dish does not list. */
const OTHER_COLOUR = 0.15;
/** A grape or region is only "classic" with a dish in a colour that suits it: red Burgundy is not, with cod. */
const CLASSIC_COLOUR = 0.6;

const RIPENESS_POINTS: Record<DinnerRipeness, number> = {
  best: 6,
  soon: 6,
  early: 0,
  unknown: 0,
  "maybe-past": -3,
  past: -14,
  young: -30,
};

const clamp = (n: number) => Math.min(5, Math.max(0, n));

export const pairingWine = (item: CellarItem): PairingWine => ({
  type: item.type,
  name: `${item.producer} ${item.wineName}`,
  region: item.region,
  appellation: item.appellation ?? null,
  countryCode: item.countryCode,
});

export interface WineReading {
  type: PairingWine["type"];
  taste: Taste;
  grapes: Grape[];
  place: WineStyle | null;
  knowledge: DinnerKnowledge;
}

/** A wine on the four axes, and what that rests on. */
export function readTaste(wine: PairingWine): WineReading {
  const grapes = grapesOf(wine);
  const place = placeOf(wine, grapes);
  const label = labelTaste(wine);
  // The colour's baseline, moved by the region (pairing.ts). A country alone moves nothing: see `placeOf`.
  const base: Taste =
    place === null
      ? wineProfile({ type: wine.type, countryCode: null, region: null })
      : wineProfile({
          type: wine.type,
          countryCode: wine.countryCode,
          region: `${wine.region ?? ""} ${wine.appellation ?? ""}`,
          name: wine.name,
        });
  const taste = { ...base };
  // The grape counts for two thirds in still, dry wines (the old app's 65 / 35). A sparkling, sweet or fortified
  // wine is made what it is in the cellar: Champagne from Pinot Noir has no tannin.
  if (grapes.length > 0 && (wine.type === "red" || wine.type === "white")) {
    const mean = (axis: keyof Taste) => grapes.reduce((sum, g) => sum + g[axis], 0) / grapes.length;
    for (const axis of ["body", "tannin", "acidity", "sweetness"] as const)
      taste[axis] = clamp(mean(axis) * 0.65 + base[axis] * 0.35);
    // A Riesling of 2 is a German habit; from Alsace, Austria and most other places it is dry.
    if (
      wine.type === "white" &&
      place !== "riesling" &&
      (place !== null || driesItsWhites(wine.countryCode))
    )
      taste.sweetness = Math.min(taste.sweetness, place === "alsace" ? 1.5 : 0.8);
  }
  // Sweet wine keeps the acidity of its grape, which is what makes a Riesling Auslese fresh.
  if (wine.type === "dessert" && grapes.length > 0)
    taste.acidity = grapes.reduce((sum, g) => sum + g.acidity, 0) / grapes.length;
  Object.assign(taste, label);
  const labelled = Object.keys(label).length > 0;
  return {
    type: wine.type,
    taste,
    grapes,
    place,
    knowledge:
      grapes.length > 0 || place !== null || labelled
        ? "known"
        : wine.countryCode || hasRegion(wine)
          ? "country"
          : "colour",
  };
}

/** 1 at the ideal, 0 three tolerances away: the old app's measure. */
const closeness = (value: number, [ideal, tolerance]: readonly [number, number]) =>
  Math.max(0, 1 - Math.abs(value - ideal) / tolerance / 3);

/** How a wine suits a dish: food only, nothing about its age. */
export const matchFood = (wine: PairingWine, d: Dish): FoodMatch =>
  matchReading(readTaste(wine), d);

/** Reading a record is by far the most work and has nothing to do with the dish: done once per wine of the list. */
const readings = new WeakMap<CellarItem, WineReading>();
export function readingOf(item: CellarItem): WineReading {
  let reading = readings.get(item);
  if (!reading) readings.set(item, (reading = readTaste(pairingWine(item))));
  return reading;
}

function matchReading({ type, taste, grapes, place, knowledge }: WineReading, d: Dish): FoodMatch {
  const sweetDish = d.sweetness[0] >= 3.5;
  // An Auslese is often recorded as a white wine. Beside a dessert it is the dessert wine it tastes like.
  const kind = sweetDish && type === "white" && taste.sweetness >= 3.5 ? "dessert" : type;
  const colour = (DINNER_COLOURS[d.id] ?? d.weights)[kind] ?? OTHER_COLOUR;
  const suits = colour >= CLASSIC_COLOUR;
  const known = DINNER_DISHES[d.id].grapes;
  const grape = suits ? grapes.find((g) => known.includes(g.name)) : undefined;
  const region =
    suits &&
    place !== null &&
    d.styles.includes(place) &&
    (grape !== undefined || isHomeWine(place, grapes))
      ? place
      : null;
  const sweetAndStrong = taste.sweetness >= 2.5 && suits && ["fortified", "dessert"].includes(type);
  /** Beside salty cheese that is a pair of its own, whatever the cheese asks of other wines. */
  const sweetAndSalty = sweetAndStrong && d.group === "cheese";

  // The old app's points: colour weighs most, then the four axes, then what is classic.
  let score =
    colour * 42 +
    closeness(taste.body, d.body) * 14 +
    closeness(taste.tannin, d.tannin) * 14 +
    closeness(taste.acidity, d.acidity) * 12 +
    (sweetAndSalty ? 1 : closeness(taste.sweetness, d.sweetness)) * 10;
  if (grape) score += 8;
  if (region) score += 6;

  const off = (axis: keyof Taste, side: 1 | -1) => (taste[axis] - d[axis][0]) * side;
  const cautions: DinnerCaution[] = [];
  // Hard tannin turns metallic with fish and burns with chili. Sugar covers it: vintage port and Stilton.
  if (taste.tannin >= 3 && d.tannin[0] <= 1 && taste.sweetness < 2.5) cautions.push("tannin-clash");
  // A dessert makes a wine that is less sweet than itself taste thin and sour.
  if (sweetDish && taste.sweetness < 2.5) cautions.push("too-dry");
  // Sweet wine drowns oysters, white fish or a salad; with a dish that likes a touch of it, it only gets in the way.
  // Nuts bear a tawny or a PX too, though a drier one suits them better.
  const bearsSweet = sweetDish || sweetAndSalty || (sweetAndStrong && d.id === "nuts");
  const tooSweet = bearsSweet || taste.sweetness < 2.5 ? 0 : off("sweetness", 1);
  if (tooSweet > 1.5) cautions.push("too-sweet");
  // The old scoring let a mismatch cost next to nothing, so that nearly every red was "good" with nearly every
  // dish. Past what a dish bears, each step now takes points off; half of them where the pairing is a classic one,
  // which has proved itself at the table.
  const classic = grape !== undefined || region !== null;
  const beyond: Array<{ note: DinnerCaution; past: number }> = [];
  const bears = (axis: keyof Taste, side: 1 | -1, most: number, note: DinnerCaution) => {
    const past = off(axis, side) - most;
    if (past > 0) beyond.push({ note, past });
  };
  if (!cautions.includes("tannin-clash") && taste.sweetness < 2.5)
    bears("tannin", 1, 0.9, "tannin-firm");
  bears("body", 1, 1, "too-heavy");
  // A Moscato d'Asti is meant to be light beside a dessert.
  bears("body", -1, sweetDish ? 2 : 1, "too-light");
  bears("acidity", -1, 0.8, "low-acidity");
  // A little past it on one point is nothing to speak of in a classic pairing: a fino with the olives. On two it is:
  // a Châteauneuf-du-Pape is both too heavy and too soft for charcuterie, whatever its grape.
  if (!classic || beyond.length > 1 || beyond.some((b) => b.past > 0.5))
    for (const { note, past } of beyond) {
      cautions.push(note);
      score -= Math.min(16, 3 + past * 9) * (classic ? 0.5 : 1);
    }
  if (!suits) cautions.push("unusual-colour");
  const clash =
    cautions.includes("tannin-clash") || cautions.includes("too-dry") || tooSweet >= 2.5;
  if (tooSweet > 1.5) score -= 10 * tooSweet;

  const reasons: DinnerReason[] = [];
  if (grape) reasons.push({ code: "grape", grape: grape.name });
  if (region) reasons.push({ code: "region", region });
  if (taste.tannin >= 3.5 && d.tannin[0] >= 3.5) reasons.push({ code: "tannin" });
  // With nuts neither is said: they are no dessert, and a tawny is more than a touch.
  const speaksOfSweet = d.id !== "nuts";
  if (speaksOfSweet && (sweetAndSalty || (sweetDish && taste.sweetness >= 2.5)))
    reasons.push({ code: d.group === "cheese" ? "salty" : "sweetness" });
  if (
    speaksOfSweet &&
    !sweetDish &&
    tooSweet <= 1.5 &&
    taste.sweetness >= 1 &&
    d.sweetness[0] >= 1.5
  )
    reasons.push({ code: "off-dry" });
  if (taste.acidity >= 3.8 && d.acidity[0] >= 4) reasons.push({ code: "acidity" });
  if (Math.abs(off("body", 1)) <= 0.8) reasons.push({ code: "body" });
  if (colour >= 0.9) reasons.push({ code: "colour" });

  score = Math.max(0, Math.min(100, Math.round(score)));
  let level: DinnerLevel | null =
    score >= GREAT_FROM && (grape !== undefined || region !== null || score >= GREAT_UNPROVEN)
      ? "great"
      : score >= GOOD_FROM
        ? "good"
        : score >= COULD_WORK_FROM
          ? "could-work"
          : null;
  if (clash) level = null;
  // Nobody can vouch for a wine of which nothing is recorded.
  else if (level !== null && knowledge === "colour") level = "could-work";
  else if (level === "great" && knowledge === "country") level = "good";
  // "Could work" always says what holds it back, also when that is only that nothing makes it a classic.
  if (level === "could-work" && cautions.length === 0) cautions.push("no-classic");
  // Without a grape or a region the four axes are an average of the colour: enough to put a wine in its order, not
  // to say of this one that it is firm or fresh. Only that a sweet wine is sweet is in its kind.
  const vouched = (code: DinnerReason["code"] | DinnerCaution) =>
    knowledge === "known" ||
    code === "colour" ||
    code === "unusual-colour" ||
    (type === "dessert" && ["sweetness", "salty", "too-sweet"].includes(code));
  return {
    score,
    level,
    reasons: reasons.filter((r) => vouched(r.code)).slice(0, 3),
    cautions: clash ? cautions : cautions.filter(vouched),
    knowledge,
  };
}

export function ripenessOf(drink: CellarItem["drink"]): DinnerRipeness {
  // The rough table is unsure of the last part of its window as well: only beyond its end may it be past.
  if (drink.uncertain) return (drink.position ?? 0) > 1 ? "maybe-past" : "unknown";
  switch (drink.phase) {
    case "peak":
      return "best";
    case "ready":
      return "soon";
    case "developing":
      return "early";
    case "young":
      return "young";
    case "past":
      return "past";
    default:
      return "unknown";
  }
}

const RANK: Record<DinnerLevel, number> = { great: 0, good: 1, "could-work": 2 };
/** The wine's level in points, so that what is known (which caps the level) also counts in the order. */
const LEVEL_TOP: Record<DinnerLevel, number> = {
  great: 100,
  good: GREAT_FROM - 1,
  "could-work": GOOD_FROM - 1,
};

/** The best bottles of a cellar with a dish. */
export function pairDinner(items: readonly CellarItem[], dishId: DishId): DinnerAnswer {
  const d = dishById(dishId)!;
  const present = items.filter((item) => item.count > 0);
  const judged = present
    .flatMap((item, n) => {
      const match = matchReading(readingOf(item), d);
      if (match.level === null) return [];
      const ripeness = ripenessOf(item.drink);
      // Past its best is a gamble: still an idea, never a sure one.
      const level = ripeness === "past" ? "could-work" : match.level;
      const total = Math.min(match.score, LEVEL_TOP[level]) + RIPENESS_POINTS[ripeness];
      return [{ pick: { ...match, item, level, ripeness } satisfies DinnerPick, total, n }];
    })
    .sort(
      (a, b) =>
        b.total - a.total ||
        RANK[a.pick.level] - RANK[b.pick.level] ||
        a.pick.item.drink.urgency - b.pick.item.drink.urgency ||
        a.n - b.n,
    );

  const picks: DinnerPick[] = [];
  const setAside: DinnerSetAside[] = [];
  const offered = new Set<string>();
  const aside = new Set<string>();
  for (const { pick } of judged) {
    const { item } = pick;
    const reserved = (item.reserved?.count ?? 0) >= item.count;
    if (reserved || pick.ripeness === "young") {
      // Said only where it would have been a real choice.
      if (pick.level === "could-work" || aside.has(item.wineId)) continue;
      aside.add(item.wineId);
      setAside.push({ ...pick, why: reserved ? "reserved" : "young" });
    } else if (!offered.has(item.wineId)) {
      offered.add(item.wineId);
      picks.push(pick);
    }
  }
  return {
    dish: dishId,
    picks: picks.slice(0, DINNER_PICKS),
    setAside: setAside.slice(0, DINNER_SET_ASIDE),
    considered: new Set(present.map((item) => item.wineId)).size,
  };
}
