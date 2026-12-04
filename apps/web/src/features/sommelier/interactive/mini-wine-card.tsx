"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import {
  formatVintage,
  wineLabel,
  type InteractiveWine,
  type SommelierBottle,
} from "@cellr/domain";
import { ReservedNote } from "@/features/cellar/reserved-note";
import { placeLine } from "@/features/cellar/wine-visuals";
import { WinePicture } from "@/features/cellar/wine-picture";
import { PhasePill } from "@/features/tonight/pick-bits";
import { buttonStyles } from "@/ui/button";
import { Disclosure } from "@/ui/disclosure";
import { ChevronRightIcon } from "@/ui/icons";
import { PinIcon } from "../bottle-card";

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

/** "1 gereserveerd": the bottles kept for an occasion, from the counted stock. Null when none is. */
export const reservedLine = (wine: InteractiveWine, t: SommelierT): string | null =>
  wine.stock.reserved > 0 ? t("interactive.card.reserved", { count: wine.stock.reserved }) : null;

/** A row of the expanded card that leads somewhere: a whole-width link with a hairline above it. */
const ROW =
  "flex min-h-12 min-w-0 items-center gap-2.5 border-t border-hairline py-2 text-small text-ink";

/**
 * ONE WINE OF AN ANSWER, WITH ITS COUNTED FACTS (blueprint §4.1).
 *
 * Collapsed it is a small card: the wine's picture (the library's 2D picture, else the label photo, else the drawn
 * bottle on its stage), producer, wine and vintage, the counted bottles and how many are free, and the phase pill.
 * The whole header is one real button inside the heading; it opens the rest in place: type and origin, the parts
 * `interactive-answer.tsx` lays out (drinking window, serving, planner, actions), where it lies as the link that
 * opens "where is it?" on the wine's page, and the way to that page. "Take this bottle" is a footer beside the
 * button on the answer's first card, and the secondary button inside the other cards' open panel; never inside the
 * header button. The button is named by the wine (producer, wine, vintage); the figures and the phase describe it.
 * Each card keeps its own state, so several may be open.
 *
 * Nothing is shown that is not in `bottle` or `wine`: a missing fact is a missing line, never a made-up value.
 */
export function MiniWineCard({ bottle, wine, first, defaultOpen, children }: MiniWineCardProps) {
  const t = useTranslations("sommelier");
  const tTypes = useTranslations("wineTypes");
  const locale = useLocale();
  const ids = useId();
  const { places, unplaced } = wine.where;
  const origin = placeLine(bottle.region, bottle.countryCode, locale);
  const reserved = reservedLine(wine, t);
  const label = wineLabel(bottle);
  const take = (primary: boolean) => (
    <Link
      href={`/cellar/${wine.vintageId}?pick=1`}
      data-testid="interactive-take"
      className={buttonStyles({
        variant: primary ? "primary" : "secondary",
        size: "sm",
        className: "h-11 w-full sm:w-auto",
      })}
    >
      {t("takeThis")}
      <ChevronRightIcon size={16} />
    </Link>
  );
  return (
    <article
      data-testid="interactive-wine"
      data-vintage={wine.vintageId}
      // The conversation is a live region already: what is drawn here is not announced on its own.
      aria-live="off"
      className="relative min-w-0 rounded-card bg-surface shadow-raised ring-1 ring-hairline"
    >
      {/* Decoration beside the name (the button below lies under it and takes the tap). */}
      <WinePicture
        wine={{ ...bottle, image: bottle.image ?? null, ...(wine.art ? { art: wine.art } : {}) }}
        // On the narrowest phones (320) a little smaller, so the name and figures keep their room.
        className="pointer-events-none absolute top-3 left-3 z-10 h-20 w-14 rounded-[12px] max-[359px]:left-2.5 max-[359px]:h-[4.25rem] max-[359px]:w-12"
        bottleClassName="h-[84%]"
      />
      <Disclosure
        heading="h3"
        defaultOpen={defaultOpen}
        // The button is named by the wine alone; its figures and phase describe it.
        labelledBy={`${ids}-producer ${ids}-name ${ids}-year`}
        describedBy={`${ids}-facts`}
        buttonClassName="min-h-26 rounded-card py-3 pr-3.5 pl-[5.25rem] max-[359px]:min-h-22 max-[359px]:gap-2 max-[359px]:pr-3 max-[359px]:pl-[4.25rem]"
        panelClassName="break-words"
        summary={
          <span data-testid="interactive-summary" className="flex min-w-0 flex-col">
            {/* The vintage sits beside the producer, outside the name's two lines: a long name never hides it. */}
            <span className="flex min-w-0 items-baseline text-caption">
              <span
                id={`${ids}-producer`}
                className="truncate font-medium uppercase tracking-[0.12em] text-bronze"
              >
                {bottle.producer}
              </span>
              <Separator />
              <span id={`${ids}-year`} className="tnum shrink-0 text-ink-2">
                {formatVintage(bottle.year)}
              </span>
            </span>{" "}
            <span
              id={`${ids}-name`}
              className="line-clamp-2 font-display text-title leading-snug text-ink"
            >
              {bottle.wineName}
            </span>{" "}
            <span id={`${ids}-facts`} className="flex min-w-0 flex-col">
              {/* The figures wrap as wholes; a separator that would start a line is clipped away. */}
              <span className="tnum block overflow-hidden text-small text-ink-2">
                <span className="-ml-4 flex flex-wrap">
                  <span className="whitespace-nowrap">
                    <Separator />
                    <span data-testid="interactive-stock">{stockLine(wine, t)}</span>
                  </span>{" "}
                  {reserved && (
                    <span className="whitespace-nowrap">
                      <Separator />
                      <span data-testid="interactive-reserved" className="text-accent-fg">
                        {reserved}
                      </span>
                    </span>
                  )}
                </span>
              </span>
              <PhasePill phase={wine.drink.phase} className="mt-1.5 self-start" />
            </span>
          </span>
        }
      >
        <div className="flex min-w-0 flex-col gap-3 px-3.5 pb-1">
          <p
            data-testid="interactive-origin"
            className="border-t border-hairline pt-3 text-small text-ink-2"
          >
            <span className="sr-only">{t("interactive.card.facts")}: </span>
            {[tTypes(bottle.type), origin].filter(Boolean).join(" · ")}
          </p>
          {/* What the reserved bottles are kept for, and when: today's card says it, so the open card does too. */}
          <ReservedNote reserved={bottle.reserved} count={bottle.count} />
          {children}
          <div className="flex min-w-0 flex-col">
            {places.length > 0 ? (
              <Link
                href={`/cellar/${wine.vintageId}?where=1`}
                data-testid="interactive-where"
                className={ROW}
              >
                <PinIcon />
                <span className="min-w-0 flex-1">
                  {t("interactive.card.where", { places: places.join(", ") })}
                  <span className="sr-only">: {t("interactive.card.whereShow")}</span>
                  {unplaced > 0 && (
                    <span className="block text-caption text-ink-2">
                      {t("interactive.card.unplaced", { count: unplaced })}
                    </span>
                  )}
                </span>
                <ChevronRightIcon size={16} className="shrink-0 text-ink-3" />
              </Link>
            ) : (
              <p data-testid="interactive-where" className={`${ROW} text-ink-2`}>
                <PinIcon />
                {t("interactive.card.noPlace")}
              </p>
            )}
            <Link
              href={`/cellar/${wine.vintageId}`}
              data-testid="interactive-view"
              className={`${ROW} font-medium text-accent-fg`}
            >
              <span className="min-w-0 flex-1">
                {t("interactive.card.view")}
                <span className="sr-only">: {label}</span>
              </span>
              <ChevronRightIcon size={16} className="shrink-0" />
            </Link>
            {/* The other cards' "take this bottle": in the open card, as the secondary button. */}
            {!first && <p className="border-t border-hairline pt-3 pb-2.5">{take(false)}</p>}
          </div>
        </div>
      </Disclosure>
      {first && <p className="px-3.5 pb-3">{take(true)}</p>}
    </article>
  );
}

/** The dot between two figures; only a separator, so not read out. */
function Separator() {
  return (
    <span aria-hidden="true" className="inline-block w-4 shrink-0 text-center">
      ·
    </span>
  );
}
