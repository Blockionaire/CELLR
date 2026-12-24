import { placeSummary, type CellarItem, type DishId } from "@cellr/domain";
import type {
  DinnerLanguage,
  DinnerPick,
  DinnerReason,
  DinnerSetAside,
} from "@cellr/domain/dinner";
import type { Translate } from "../places/copy";

/**
 * DINNER'S WORDS that are built from data. Plain TypeScript over a translator, so copy.test.ts checks every line in
 * both languages against the real catalogue. The dishes' own names and tips come from `@cellr/domain/dinner`.
 */

/** The dishes offered on Home itself, one tap from their answer: everyday ones, each asking for another wine. */
export const QUICK_DISHES: readonly DishId[] = [
  "steak",
  "chicken",
  "pasta-tomato",
  "white-fish",
  "pizza",
  "curry",
  "hard-cheese",
  "barbecue",
];

/** The language the dishes are named in: the app's own (en or nl). */
export const dinnerLanguage = (locale: string): DinnerLanguage =>
  locale.startsWith("nl") ? "nl" : "en";

function reasonText(t: Translate, reason: DinnerReason, item: CellarItem): string {
  switch (reason.code) {
    case "grape":
      return t("mobile.dinner.reason.grape", { grape: reason.grape });
    case "region": {
      // As the wine's own record writes it, not the name of our style ("Rhône", not "rhone-north").
      const region = item.region ?? item.appellation ?? null;
      return region
        ? t("mobile.dinner.reason.region", { region })
        : t("mobile.dinner.reason.regionUnnamed");
    }
    default:
      return t(`mobile.dinner.reason.${reason.code}`);
  }
}

/** One line of why; `against` when it is what holds the wine back. */
export interface WhyLine {
  text: string;
  against: boolean;
}

/**
 * Why this bottle, and what is against it: the reasons the engine gives, then its strongest objection where the
 * wine is only "could work", or where the objection is all there is to say.
 */
export function whyLines(t: Translate, pick: DinnerPick): WhyLine[] {
  const reasons = pick.reasons.map((r) => ({
    text: reasonText(t, r, pick.item),
    against: false,
  }));
  const caution = pick.level === "great" ? undefined : pick.cautions[0];
  return caution
    ? [...reasons.slice(0, 2), { text: t(`mobile.dinner.caution.${caution}`), against: true }]
    : reasons;
}

/** How ripe it is, in words. A wine without a year has no window to speak of: nothing is said. */
export function ripenessText(t: Translate, pick: DinnerPick): string | null {
  if (pick.ripeness === "young") return null; // never a pick
  if (pick.ripeness === "unknown" && pick.item.year === null) return null;
  return t(`mobile.dinner.ripeness.${pick.ripeness}`);
}

/** What the answer lacks: said where the wine's record is too thin to go by. */
export const knowledgeText = (t: Translate, pick: DinnerPick): string | null =>
  pick.knowledge === "known" ? null : t(`mobile.dinner.knowledge.${pick.knowledge}`);

/** "In Wine fridge", "In Wine fridge and 1 other place", "No place yet". */
export function placeText(t: Translate, item: Pick<CellarItem, "places" | "unplaced">): string {
  const { first, more } = placeSummary(item.places, item.unplaced);
  if (first === null) return t("cellar.noPlace");
  return more > 0
    ? t("mobile.dinner.placeMore", { place: first, count: more })
    : t("mobile.dinner.place", { place: first });
}

/** "1 bottle is kept for Birthday": some of them, not all (then it is no pick). */
export const keptText = (t: Translate, item: CellarItem): string | null =>
  item.reserved && item.reserved.count > 0
    ? t("mobile.dinner.someKept", { count: item.reserved.count, title: item.reserved.title })
    : null;

/** Why a wine that suits is not for tonight. */
export function asideText(t: Translate, aside: DinnerSetAside): string {
  if (aside.why === "reserved")
    return t("mobile.dinner.aside.reserved", { title: aside.item.reserved?.title ?? "" });
  const year = aside.item.drink.from;
  return year === null
    ? t("mobile.dinner.aside.youngUnknown")
    : t("mobile.dinner.aside.young", { year: String(year) });
}

/** Everything a pick's card shows, in one sentence for VoiceOver. */
export function pickLabel(t: Translate, pick: DinnerPick, year: string, first: boolean): string {
  return [
    first ? t("mobile.dinner.first") : null,
    `${pick.item.wineName} ${year}`,
    pick.item.producer,
    t(`mobile.dinner.level.${pick.level}`),
    ...whyLines(t, pick).map((why) => why.text),
    ripenessText(t, pick),
    knowledgeText(t, pick),
    placeText(t, pick.item),
    keptText(t, pick.item),
  ]
    .filter(Boolean)
    .join(". ");
}
