"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  formatVintage,
  type BottleAnnotation,
  type BottleArtRef,
  type SommelierBottle,
} from "@cellr/domain";
import { ReservedNote } from "@/features/cellar/reserved-note";
import { placeLine } from "@/features/cellar/wine-visuals";
import { WinePicture } from "@/features/cellar/wine-picture";
import { PhasePill } from "@/features/tonight/pick-bits";
import { buttonStyles } from "@/ui/button";
import { ChevronRightIcon } from "@/ui/icons";
import { AnnotationView } from "./annotation-view";

/**
 * A bottle from the cellar the sommelier points at: the wine as itself (its label photo when there is one),
 * where it is, and the way from the advice to the glass — "take this bottle" opens it on its own page.
 *
 * Shared by the Sommelier screen and the interactive answer (features/sommelier/interactive): one card, drawn the
 * same wherever an answer shows a wine. `art` is the library's 2D picture, which only an interactive answer knows;
 * left out, the card is exactly what it always was.
 */
export function BottleCard({
  bottle,
  first,
  annotation = null,
  emphasis = null,
  art,
}: {
  bottle: SommelierBottle;
  first: boolean;
  annotation?: BottleAnnotation | null;
  emphasis?: "serving" | "keeping" | null;
  art?: BottleArtRef | null | undefined;
}) {
  const t = useTranslations("sommelier");
  const locale = useLocale();
  const where = placeLine(bottle.region, bottle.countryCode, locale);
  return (
    <article className="relative flex gap-4 rounded-card bg-surface p-3 pr-4 shadow-raised ring-1 ring-hairline">
      <WinePicture
        wine={{ ...bottle, image: bottle.image ?? null, ...(art ? { art } : {}) }}
        className="h-28 w-[4.75rem] shrink-0 rounded-[14px]"
        bottleClassName="h-[84%]"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="truncate text-caption font-medium uppercase tracking-[0.12em] text-bronze">
          {bottle.producer}
        </p>
        <h3 className="font-display text-title leading-snug text-ink">
          <Link href={`/cellar/${bottle.vintageId}`} className="after:absolute after:inset-0">
            {bottle.wineName}
          </Link>
        </h3>
        <p className="text-small text-ink-2">
          <span className="tnum">{formatVintage(bottle.year)}</span>
          {where && <span> · {where}</span>}
        </p>
        <ReservedNote reserved={bottle.reserved} count={bottle.count} className="mt-1" />
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-caption text-ink-2">
          <PhasePill phase={bottle.drinkPhase} />
          <span className="inline-flex items-center gap-1">
            <PinIcon />
            {bottle.places[0] ?? t("noPlace")}
          </span>
          <span>{t("bottles", { count: bottle.count })}</span>
        </p>
        {annotation && (
          <div className="mt-2 border-t border-hairline pt-2">
            <AnnotationView annotation={annotation} emphasis={emphasis} />
          </div>
        )}
        <Link
          href={`/cellar/${bottle.vintageId}?pick=1`}
          className={buttonStyles({
            variant: first ? "primary" : "secondary",
            size: "sm",
            className: "relative z-10 mt-3 self-start",
          })}
        >
          {t("takeThis")}
          <ChevronRightIcon size={16} />
        </Link>
      </div>
    </article>
  );
}

export function PinIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className="text-bronze"
    >
      <path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.3" />
    </svg>
  );
}
