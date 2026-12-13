"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { formatVintage, type CellarItem } from "@cellr/domain";
import { PHASE_COLOUR } from "@/features/cellar/phase-colour";
import { imageUrl } from "@/features/cellar/label-image";
import { labelMark, shapeFor } from "@/features/cellar/wine-visuals";
import { BottleGlyph } from "@/ui/bottle-glyph";
import { cn } from "@/ui/cn";
import { ChevronRightIcon, SommelierIcon } from "@/ui/icons";
import { HeroArt } from "./hero-art";

/**
 * Tonight, with a bottle: the reason to open the app is one wine of the person's own cellar, standing taller than
 * the hero that holds it, with why it is put forward in the cellar's own words (where it is in its window, and how
 * many are left). The wines are the server's suggestions for tonight (`tonightWines` in the domain: at their best
 * first, never one past its window); nothing is chosen here. "Something else" walks through them. The way to
 * choosing by what is on the table ("Help me choose") stays inside the hero.
 *
 * When the cellar has nothing to put forward, Home shows the question instead (TonightHero in home-screen.tsx).
 */
export function TonightPick({ picks }: { picks: CellarItem[] }) {
  const t = useTranslations("home");
  // counts every "Something else", so the bottle that comes back round is set down like any other
  const [turn, setTurn] = useState(0);
  const pick = picks[turn % picks.length]!;
  const vintage = formatVintage(pick.year);
  const href = `/cellar/${pick.vintageId}`;

  return (
    <section
      aria-labelledby="tonight-title"
      data-testid="tonight-hero"
      data-pick={pick.vintageId}
      // the bottle stands taller than the card: the room above is the bottle's
      className="relative mt-10 md:mt-16"
    >
      <div className="relative rounded-[28px] bg-hero p-5 text-hero-ink shadow-raised md:p-8">
        {/* candlelight where the bottle stands */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[28px] bg-[radial-gradient(60%_80%_at_85%_30%,rgb(255_214_170/0.22),transparent_70%)]"
        />

        {/* The words of every suggestion lie in one place, only tonight's to be seen: the place is as tall as the
            longest of them, so "Something else" changes the words and moves nothing under the finger. */}
        <div className="relative grid pr-[7.5rem] md:pr-[13rem]">
          {/* said again by a screen reader when "Something else" changes it */}
          <div aria-live="polite" className="col-start-1 row-start-1 min-w-0">
            <PickWords key={pick.vintageId} pick={pick} />
          </div>
          {picks
            .filter((other) => other.vintageId !== pick.vintageId)
            .map((other) => (
              <PickWords key={other.vintageId} pick={other} spacer />
            ))}
        </div>

        {/* below the bottle's foot on a phone, so the row has the card's whole width */}
        <div className="relative mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 md:pr-[13rem]">
          <Link
            href={href}
            data-testid="tonight-view"
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-hero-gold px-5 text-small font-semibold text-[#2b0b14] outline-none transition-transform duration-200 ease-spring focus-visible:ring-2 focus-visible:ring-hero-ink focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--hero-from)] active:scale-[0.97] motion-reduce:transition-none"
          >
            {t("pickView")}
            <ChevronRightIcon size={16} />
          </Link>
          {picks.length > 1 && (
            <button
              type="button"
              data-testid="tonight-other"
              aria-label={t("pickOtherLabel")}
              onClick={() => setTurn((n) => n + 1)}
              className="h-11 rounded-full px-1 text-small font-medium text-hero-ink underline decoration-hero-ink/40 underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-hero-ink"
            >
              {t("pickOther")}
            </button>
          )}
        </div>

        {/* the way to choosing by what is on the table: the question Home used to open with */}
        <Link
          href="/tonight"
          data-testid="tonight-cta"
          aria-label={`${t("heroCta")}, ${t("pairingHint")}`}
          className="relative mt-3 flex h-12 items-center gap-3 rounded-full bg-white/10 pl-4 pr-3 text-small text-hero-ink outline-none transition-colors duration-150 hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-hero-ink md:mr-[13rem]"
        >
          <SommelierIcon size={18} className="shrink-0 text-hero-gold" />
          {/* what the line does comes first and is always there in full; its hint gives way when room is short */}
          <span className="flex min-w-0 flex-1 items-baseline">
            <span className="shrink-0 font-semibold">{t("heroCta")}</span>
            <span aria-hidden="true" className="shrink-0 whitespace-pre text-hero-ink/50">
              {" · "}
            </span>
            <span data-testid="tonight-hint" className="min-w-0 truncate text-hero-ink/75">
              {t("pairingHint")}
            </span>
          </span>
          <ChevronRightIcon size={16} className="shrink-0 opacity-70" />
        </Link>

        {/* the bottle itself: decoration that is also a way in (the button beside it says where it leads) */}
        <Link
          href={href}
          tabIndex={-1}
          aria-hidden="true"
          data-testid="tonight-bottle"
          className="absolute -top-9 right-2 block h-[15rem] w-[7rem] md:-top-12 md:right-10 md:h-[19.5rem] md:w-[9.5rem]"
        >
          {/* a warm halo, so dark glass still reads on the wine colour, and the floor it stands on */}
          <span className="absolute inset-x-[-25%] bottom-[2%] top-[10%] rounded-full bg-[radial-gradient(closest-side_at_50%_55%,rgb(255_226_178/0.26),rgb(255_226_178/0.08)_55%,transparent)]" />
          <span className="absolute inset-x-2 bottom-0.5 h-3 rounded-[50%] bg-black/45 blur-[6px]" />
          <span
            key={pick.vintageId}
            className={cn(
              "absolute inset-0 flex items-end justify-center pb-1.5 [container-type:size]",
              // the first bottle arrives with the page; one that takes its place is set down
              turn > 0 && "pick-bottle-in",
            )}
          >
            {pick.art ? (
              <HeroArt art={pick.art} />
            ) : (
              <BottleGlyph
                shape={shapeFor(pick.type)}
                tint={pick.type}
                mark={labelMark(pick.producer, pick.wineName)}
                year={vintage}
                labelUrl={pick.image?.texture ? imageUrl(pick.image.id, "texture") : undefined}
                className="relative h-full w-auto drop-shadow-[0_14px_18px_rgb(0_0_0/0.35)]"
              />
            )}
          </span>
        </Link>
      </div>
    </section>
  );
}

/** A part of a line that carries its separating dot in front of it, one letter wide. */
const DOT = "before:inline-block before:w-[1em] before:text-center before:content-['·']";

/**
 * A suggestion in words: whose wine, which, its year, and why now (where it is in its own window, that window, how
 * many are left). As a `spacer` it only takes up its room: not seen, not read out, not named.
 */
function PickWords({ pick, spacer = false }: { pick: CellarItem; spacer?: boolean }) {
  const t = useTranslations("home");
  const drink = useTranslations("drink");
  const window =
    pick.drink.from !== null && pick.drink.until !== null && !pick.drink.uncertain
      ? drink("window", { from: pick.drink.from, until: pick.drink.until })
      : null;
  return (
    <div
      aria-hidden={spacer || undefined}
      className={spacer ? "invisible col-start-1 row-start-1 min-w-0" : "ds-panel-in"}
    >
      <p className="text-caption font-medium uppercase tracking-[0.18em] text-hero-gold">
        {t("heroEyebrow")}
      </p>
      <p className="mt-2 truncate text-caption uppercase tracking-[0.12em] text-hero-ink/75">
        {pick.producer}
      </p>
      <h2
        id={spacer ? undefined : "tonight-title"}
        className="mt-1 line-clamp-3 font-display text-[2rem] leading-[1.04] text-balance [overflow-wrap:anywhere] md:text-[2.75rem]"
      >
        {pick.wineName}
      </h2>
      <p className="mt-1 font-display text-title text-hero-gold tnum">{formatVintage(pick.year)}</p>
      <p
        data-testid={spacer ? undefined : "tonight-why"}
        className="mt-3 text-small leading-snug text-hero-ink/85 text-balance"
      >
        {pick.drink.phase !== "unknown" && (
          <span className="inline-flex items-center gap-1.5 font-medium text-hero-ink">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full ring-1 ring-hero-ink/40"
              style={{ background: PHASE_COLOUR[pick.drink.phase] }}
            />
            {drink(`phase.${pick.drink.phase}`)}
          </span>
        )}
        {/* The window and the count, a dot between them. Where they do not fit on one line the count goes to
            the next, and the dot that would open that line falls outside the box (each part carries its dot in
            front; the box is cut one dot's width to the left). */}
        <span className="block overflow-hidden">
          <span className="-ml-[1em] flex flex-wrap">
            {window && <span className={cn(DOT, "tnum")}>{window}</span>}
            <span className={DOT}>
              {pick.count === 1 ? t("pickLast") : t("pickCount", { count: pick.count })}
            </span>
          </span>
        </span>
      </p>
    </div>
  );
}
