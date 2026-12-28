"use client";

import { useLocale, useTranslations } from "next-intl";
import { bottlePrice, formatDay, formatMoney, formatOwnDay, type BottleView } from "@cellr/domain";

/** "Wine fridge · Shelf 2 · Position 3", or "Not placed yet". */
export function BottleSpot({
  bottle,
  short = false,
}: {
  bottle: Pick<BottleView, "locationLabel" | "row" | "col">;
  /** Leave out the place's name (when the surrounding text already says where). */
  short?: boolean;
}) {
  const t = useTranslations("vintage");
  if (bottle.locationLabel === null || bottle.row === null || bottle.col === null)
    return <>{t("notPlaced")}</>;
  const spot = t("spot", { row: bottle.row, col: bottle.col });
  return <>{short ? spot : `${bottle.locationLabel} · ${spot}`}</>;
}

/** Money in the household's currency, in the viewer's number format ("€ 24,50"). */
export function useMoney(currency: string | null) {
  const locale = useLocale();
  return (cents: number): string => formatMoney(cents, currency, locale);
}

/** One bottle's own price, in the currency it was entered in (the household's when it has none); null without one. */
export function useBottlePrice(household: string | null) {
  const locale = useLocale();
  return (bottle: Pick<BottleView, "priceCents" | "currency">): string | null =>
    bottlePrice(bottle, household, locale);
}

/** "12 Oct 2026" from a calendar day or timestamp, without shifting across time zones. */
export function useDay() {
  const locale = useLocale();
  return (iso: string): string => formatDay(iso, locale);
}

/** The day something happened, for the person who reads it (their own time zone). Not for a page the server renders. */
export function useOwnDay() {
  const locale = useLocale();
  return (iso: string): string => formatOwnDay(iso, locale);
}
