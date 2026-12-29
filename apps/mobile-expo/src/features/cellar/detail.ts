import {
  currentValueCents,
  currentValueCurrency,
  groupBottlesByPlace,
  historyEvents,
  summarizePlaces,
  summarizeScores,
  whereSummary,
  type BottleView,
  type DrinkSummary,
  type HistoryEvent,
  type RatingSummary,
  type TastingView,
  type ValueBasis,
  type VintageDetail,
  type VintageInsightView,
  valueBasisOf,
  valueSizeUnsure,
  worthAgainstPaid,
} from "@cellr/domain";
import { lookedUpOn } from "./value-trust";

/**
 * WHAT THE WINE'S PAGE SHOWS, worked out from `GET /cellar/:vintageId` (and the stored value, when there is one)
 * exactly as the web's page does (apps/web/src/features/cellar/vintage-screen.tsx): real numbers only, nothing made
 * up for what is not known. Plain data; the screen only words it.
 */

/** "Wine fridge", "Wine fridge +1", or not placed (label null). */
export interface PlaceValue {
  label: string | null;
  more: number;
}

/** Under the place: one bottle's own spot, or for several how many spots (and how many have none). */
export type PlaceDetail =
  | { kind: "spot"; row: number; col: number }
  | { kind: "spots"; count: number; unplaced: number }
  | null;

export interface WineFacts {
  count: number;
  place: PlaceValue | null;
  placeDetail: PlaceDetail;
  /** The drinking window, when it is certain enough to show (the web hides an uncertain one). */
  window: { from: number; until: number } | null;
  /** Years left in the window, while it is open and at least one is left. */
  yearsLeft: number | null;
  averageCents: number | null;
  /** What it is worth now: the household's own value, or a stored estimate. Never asked for here. */
  worthCents: number | null;
  /** The currency that worth is in, never relabelled: the household's for its own value, else the estimate's. */
  worthCurrency: string | null;
  /** That worth may be another bottle size's: no page it rests on states one. */
  worthSizeUnsure: boolean;
  /** What the worth rests on, and the day it was looked up. */
  worthFrom: { basis: ValueBasis | null; on: string | null };
  /**
   * Worth against what was paid, as a fraction (0.25 = 25 % more); null when the worth is in another currency than
   * the household's, in which what was paid is counted (money.ts).
   */
  delta: number | null;
  latestPurchase: string | null;
  summary: RatingSummary | null;
  /** The bottles in the cellar, by place, then shelf and position; those without a place last. */
  groups: { label: string | null; bottles: BottleView[] }[];
  /** Added and opened, by day, newest first. */
  history: HistoryEvent[];
  /** The opened bottle "How was it?" is for: the newest one you have not rated, else the newest. */
  rateTarget: BottleView | null;
  /** What people said about bottles that are no longer listed among the opened ones. */
  earlier: TastingView[];
}

export function yearsLeftOf(drink: DrinkSummary): number | null {
  const open = drink.phase === "developing" || drink.phase === "peak" || drink.phase === "ready";
  if (drink.yearsLeft === null || !open) return null;
  const years = Math.round(drink.yearsLeft);
  return years >= 1 ? years : null;
}

/** The person's own tasting of this opened bottle, if any. */
export const mineFor = (detail: Pick<VintageDetail, "tastings">, bottleId: string) =>
  detail.tastings.find((t) => t.mine && t.bottleId === bottleId) ?? null;

export function wineFacts(
  detail: VintageDetail,
  insight: VintageInsightView | null | undefined,
): WineFacts {
  const count = detail.bottles.length;
  const places = summarizePlaces(detail.bottles);
  const located = whereSummary(detail.bottles);
  const place: PlaceValue | null =
    places.length === 0 ? null : { label: places[0]!.label, more: places.length - 1 };
  const placeDetail: PlaceDetail = located.single
    ? { kind: "spot", row: located.single.row!, col: located.single.col! }
    : located.spots.length === 0
      ? null
      : { kind: "spots", count: located.spots.length, unplaced: located.unplaced };

  const { drink } = detail;
  const window =
    !drink.uncertain && drink.from !== null && drink.until !== null
      ? { from: drink.from, until: drink.until }
      : null;

  const averageCents = detail.averagePriceCents;
  const worthCents = insight?.ready ? currentValueCents(insight) : null;
  const worthCurrency = insight?.ready ? currentValueCurrency(insight) : null;
  const delta = worthAgainstPaid(
    { cents: worthCents, currency: worthCurrency },
    { cents: averageCents, currency: detail.currency },
  );

  const latestPurchase =
    detail.bottles
      .flatMap((b) => (b.purchasedAt ? [b.purchasedAt] : []))
      .sort()
      .at(-1) ?? null;

  const rateTarget =
    detail.opened.find((b) => mineFor(detail, b.id) === null) ?? detail.opened[0] ?? null;

  return {
    count,
    place,
    placeDetail,
    window,
    yearsLeft: yearsLeftOf(drink),
    averageCents,
    worthCents,
    worthCurrency,
    worthSizeUnsure: insight?.ready ? valueSizeUnsure(insight) : false,
    worthFrom: insight?.ready
      ? { basis: valueBasisOf(insight), on: lookedUpOn(insight) }
      : { basis: null, on: null },
    delta,
    latestPurchase,
    summary: summarizeScores(detail.tastings.flatMap((t) => (t.score === null ? [] : [t.score]))),
    groups: groupBottlesByPlace(detail.bottles),
    history: historyEvents([...detail.bottles, ...detail.opened]),
    rateTarget,
    earlier: detail.tastings.filter(
      (t) => t.bottleId === null || !detail.opened.some((b) => b.id === t.bottleId),
    ),
  };
}

/** A bottle's spot as data: the place's name, shelf and position, or not placed. */
export type Spot = { label: string; row: number; col: number } | null;

export const spotOf = (bottle: Pick<BottleView, "locationLabel" | "row" | "col">): Spot =>
  bottle.locationLabel === null || bottle.row === null || bottle.col === null
    ? null
    : { label: bottle.locationLabel, row: bottle.row, col: bottle.col };
