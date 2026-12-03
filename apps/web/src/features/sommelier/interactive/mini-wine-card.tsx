"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { InteractiveWine, SommelierBottle } from "@cellr/domain";
import { BottleCard, PinIcon } from "../bottle-card";

export interface MiniWineCardProps {
  /** The card's wine as the answer names it (producer, wine, vintage, its label photo). */
  bottle: SommelierBottle;
  /** The app's counted facts for it (`answer.interactive.wines[n]`): nothing is shown that is not in here. */
  wine: InteractiveWine;
  /** The answer's first card: its "take this bottle" is the primary button. */
  first: boolean;
  /**
   * Whether the card starts open. Each card keeps its own state, so several may be open at once; the answer only
   * says where each starts (a stock answer's wine on the newest turn starts open).
   */
  defaultOpen?: boolean | undefined;
  /**
   * What the expanded card holds below its own lines, laid out by `interactive-answer.tsx`: the drink timeline, the
   * serving card, the quantity planner and the actions of this wine. Hidden with the card when it is collapsed.
   */
  children?: ReactNode;
}

/** The sommelier namespace's translator. */
type SommelierT = ReturnType<typeof useTranslations<"sommelier">>;

/** "3 flessen · 2 vrij": the bottles there are and how many are free to open, from the counted stock. */
export const stockLine = (wine: InteractiveWine, t: SommelierT): string =>
  t("interactive.card.stock", { bottles: wine.stock.bottles, free: wine.stock.free });

/**
 * ONE WINE OF AN ANSWER, WITH ITS COUNTED FACTS (blueprint §4.1).
 *
 * PR A draws it plainly and completely: today's card (with the library's 2D picture when the wine has one), then the
 * counted lines (bottles and how many are free, where it lies as the link that opens "where is it?" on the wine's
 * page, a link to the wine), then the parts `interactive-answer.tsx` lays out. PR B replaces the drawing with the
 * collapsed mini card and its disclosure; this props type is final.
 */
export function MiniWineCard({ bottle, wine, first, children }: MiniWineCardProps) {
  const t = useTranslations("sommelier");
  const { places, unplaced } = wine.where;
  return (
    <div
      data-testid="interactive-wine"
      data-vintage={wine.vintageId}
      className="flex flex-col gap-2"
    >
      <BottleCard bottle={bottle} first={first} art={wine.art} />
      <div
        // The conversation is a live region already: what is drawn here is not announced on its own.
        aria-live="off"
        className="flex min-w-0 flex-col gap-2 rounded-card bg-raised px-4 py-3 text-small text-ink-2 break-words"
      >
        <p className="sr-only">{t("interactive.card.facts")}</p>
        <p data-testid="interactive-stock" className="tnum text-ink">
          {stockLine(wine, t)}
        </p>
        <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {places.length > 0 ? (
            <Link
              href={`/cellar/${wine.vintageId}?where=1`}
              data-testid="interactive-where"
              className="inline-flex min-h-11 min-w-0 items-center gap-1 text-accent-fg underline underline-offset-4"
            >
              <PinIcon />
              <span className="min-w-0">
                {t("interactive.card.where", { places: places.join(", ") })}
              </span>
              <span className="sr-only">: {t("interactive.card.whereShow")}</span>
            </Link>
          ) : (
            <span data-testid="interactive-where" className="inline-flex items-center gap-1">
              <PinIcon />
              {t("interactive.card.noPlace")}
            </span>
          )}
          {places.length > 0 && unplaced > 0 && (
            <span>{t("interactive.card.unplaced", { count: unplaced })}</span>
          )}
          <Link
            href={`/cellar/${wine.vintageId}`}
            data-testid="interactive-view"
            className="inline-flex min-h-11 items-center text-accent-fg underline underline-offset-4"
          >
            {t("interactive.card.view")}
            <span className="sr-only">
              : {bottle.producer} {bottle.wineName}
            </span>
          </Link>
        </p>
        {children}
      </div>
    </div>
  );
}
