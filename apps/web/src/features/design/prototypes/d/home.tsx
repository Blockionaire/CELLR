"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { ChevronRightIcon, SommelierIcon } from "@/ui/icons";
import { euro, totalBottles, totalValue, type Phase, type ProtoWine } from "../data";
import { ProtoPicture, wineHref } from "../parts";
import { useProtoStore } from "../store";
import { PHASE_WORDS, windowWords, PHASE_DOT, PhaseLine, ProtoPortrait } from "./bits";

/**
 * Home, two variants (Phase 1d). Phase 1c put the bottle of tonight in the hero, which stays; around it the page
 * read as a dashboard of stacked cards. Both variants drop the cards for an editorial page:
 *
 *  A. editorial: a greeting, the cellar in three figures set as one line of type, tonight's bottle breaking out of
 *     the burgundy hero, what needs attention as two quiet lines, and the collection as a shelf that already shows
 *     above the fold;
 *  B. the cellar window: the collection itself is the hero. Your bottles stand on one long lit shelf; the one for
 *     tonight is in the light, and any bottle you touch tells you about itself.
 *
 * The way to "what goes with dinner" (today's "Help me kiezen") is in both, inside the hero.
 * FICTIONAL: the name in the greeting stands in for the first name on the person's profile.
 */
const NAME = "Sam";

/** The bottles worth opening now, most urgent first: at their best and soonest past it, then merely ready. */
function tonightPicks(wines: readonly ProtoWine[]): ProtoWine[] {
  const rank: Record<Phase, number> = { peak: 0, ready: 1, fading: 2, young: 3 };
  return wines
    .filter((w) => w.bottles > 0 && w.phase !== "young")
    .sort((a, b) => rank[a.phase] - rank[b.phase] || a.window.fade - b.window.fade);
}

const why = (wine: ProtoWine) =>
  `${windowWords(wine)}. ${wine.bottles === 1 ? "Je laatste fles." : `Je hebt er ${wine.bottles}.`}`;

function useHome() {
  const { wines } = useProtoStore();
  return useMemo(() => {
    const inCellar = wines.filter((w) => w.bottles > 0);
    const count = (p: Phase) => inCellar.filter((w) => w.phase === p).length;
    return {
      inCellar,
      picks: tonightPicks(wines),
      bottles: totalBottles(inCellar),
      value: totalValue(inCellar),
      peak: count("peak"),
      fading: count("fading"),
      recent: wines.slice(0, 3),
    };
  }, [wines]);
}

/** The cellar in three figures, set as type on the page: no tiles. Each leads to where the figure is explained. */
function Figures({
  bottles,
  wines,
  value,
  onDark = false,
}: {
  bottles: number;
  wines: number;
  value: number;
  onDark?: boolean;
}) {
  const items = [
    { label: "flessen", value: String(bottles) },
    { label: "wijnen", value: String(wines) },
    { label: "betaald", value: euro(value) },
  ];
  return (
    <Link
      href="/design/prototypes/insights"
      aria-label={`Je kelder in cijfers: ${bottles} flessen, ${wines} wijnen, ${euro(value)} betaald. Naar de inzichten.`}
      className={cn(
        "group flex items-center gap-3 @4xl/frame:inline-flex",
        onDark ? "text-hero-ink" : "text-ink",
      )}
    >
      <dl
        aria-hidden="true"
        className="flex flex-1 flex-wrap items-baseline gap-x-5 gap-y-1 @4xl/frame:flex-none"
      >
        {items.map((item) => (
          <div key={item.label} className="flex items-baseline gap-1.5">
            <dd className="text-title font-medium leading-none tnum">{item.value}</dd>
            <dt className={cn("text-caption", onDark ? "text-hero-ink/70" : "text-ink-2")}>
              {item.label}
            </dt>
          </div>
        ))}
      </dl>
      <ChevronRightIcon
        size={16}
        className={cn(
          "shrink-0 transition-transform duration-quick group-hover:translate-x-0.5",
          onDark ? "text-hero-ink/70" : "text-ink-2",
        )}
      />
    </Link>
  );
}

/** What asks for attention, as lines of a page, each leading to the cellar filtered on it. */
function Attention({ peak, fading }: { peak: number; fading: number }) {
  const lines = [
    fading > 0 && {
      key: "fading" as const,
      text:
        fading === 1
          ? "1 wijn moet je binnenkort drinken"
          : `${fading} wijnen moet je binnenkort drinken`,
      hint: "Drink ze eerst",
    },
    peak > 0 && {
      key: "peak" as const,
      text: peak === 1 ? "1 wijn is nu op zijn best" : `${peak} wijnen zijn nu op hun best`,
      hint: "Het goede moment",
    },
  ].filter((l) => l !== false);
  if (lines.length === 0) return null;
  return (
    <ul className="divide-y divide-hairline border-y border-hairline">
      {lines.map((l) => (
        <li key={l.key}>
          <Link
            href={`/design/prototypes/cellar?phase=${l.key}`}
            className="group flex items-center gap-3 py-3"
          >
            <span
              aria-hidden="true"
              className={cn("size-2 shrink-0 rounded-full", PHASE_DOT[l.key])}
            />
            <span className="min-w-0 flex-1 text-body text-ink">{l.text}</span>
            <span className="shrink-0 text-caption text-ink-2">{l.hint}</span>
            <ChevronRightIcon
              size={16}
              className="shrink-0 text-ink-2 transition-transform duration-quick group-hover:translate-x-0.5"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The question the app asks today ("what are we eating?"), as the way into the sommelier. */
function DinnerEntry({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link
      href="/design/prototypes/sommelier"
      className={cn(
        "flex h-12 items-center gap-3 rounded-full pl-4 pr-3 text-small transition-colors duration-quick",
        onDark
          ? "bg-white/10 text-hero-ink hover:bg-white/15"
          : "bg-surface text-ink shadow-raised ring-1 ring-hairline",
      )}
    >
      <SommelierIcon size={18} className={onDark ? "text-hero-gold" : "text-accent-fg"} />
      <span className="min-w-0 flex-1 truncate">Kies een fles bij je eten</span>
      <ChevronRightIcon size={16} className="shrink-0 opacity-70" />
    </Link>
  );
}

/** The bottles that came in last, as lines. */
function Recent({ wines }: { wines: readonly ProtoWine[] }) {
  return (
    <ul className="divide-y divide-hairline">
      {wines.map((wine) => (
        <li key={wine.id}>
          <Link href={wineHref(wine.id)} className="flex items-center gap-3 py-3">
            <ProtoPicture
              wine={wine}
              className="h-16 w-12 shrink-0 rounded-[10px] ring-1 ring-hairline"
              bottleClassName="h-[84%]"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-display text-title leading-tight">
                {wine.name}
              </span>
              <span className="block truncate text-caption text-ink-2">
                {wine.producer} · {wine.year}
              </span>
              <PhaseLine phase={wine.phase} className="mt-0.5" />
            </span>
            <span
              className="shrink-0 text-small text-ink-2 tnum"
              aria-label={`${wine.bottles} flessen`}
            >
              ×{wine.bottles}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const today = "Donderdag 10 december";

// ---- A --------------------------------------------------------------------------------------------------------

export function HomePrototypeA() {
  const home = useHome();
  const [turn, setTurn] = useState(0);
  const pick = home.picks.length > 0 ? home.picks[turn % home.picks.length]! : null;
  const others = Math.min(home.picks.length, 3);
  const shelf = home.picks.filter((w) => w.id !== pick?.id).slice(0, 6);

  return (
    <div className="pb-8">
      <header className="px-gutter pt-6">
        <p className="eyebrow">{today}</p>
        <h1 className="mt-1 font-display text-display leading-none @4xl/frame:text-hero">
          Goedenavond, {NAME}
        </h1>
        <div className="mt-4">
          <Figures bottles={home.bottles} wines={home.inCellar.length} value={home.value} />
        </div>
      </header>

      <div className="@4xl/frame:grid @4xl/frame:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] @4xl/frame:items-start @4xl/frame:gap-10 @4xl/frame:px-gutter">
        {/* tonight: the bottle itself, taller than the hero that holds it */}
        <section aria-labelledby="tonight" className="relative mx-gutter mt-10 @4xl/frame:mx-0">
          <div className="bg-hero relative overflow-visible rounded-[28px] px-5 pb-5 pt-5 text-hero-ink shadow-floating">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[28px]"
              style={{
                background:
                  "radial-gradient(60% 80% at 85% 30%, rgb(255 214 170 / 0.22), transparent 70%)",
              }}
            />
            {pick ? (
              <>
                <div className="relative pr-[7.5rem]">
                  <p
                    id="tonight"
                    className="text-micro font-semibold uppercase tracking-[0.18em] text-hero-gold"
                  >
                    Vanavond
                  </p>
                  <p className="mt-2 truncate text-caption uppercase tracking-[0.12em] text-hero-ink/75">
                    {pick.producer}
                  </p>
                  <h2 className="mt-1 line-clamp-3 font-display text-[2rem] leading-[1.04] text-balance">
                    {pick.name}
                  </h2>
                  <p className="mt-1 font-display text-title text-hero-gold tnum">{pick.year}</p>
                  <p className="mt-3 text-small leading-snug text-balance text-hero-ink/85">
                    {why(pick)}
                  </p>
                  <div className="-mr-10 mt-4 flex items-center gap-x-4">
                    <Link
                      href={wineHref(pick.id)}
                      className="inline-flex h-11 items-center gap-1.5 rounded-full bg-hero-gold px-5 text-small font-semibold text-[#2b0b14] transition-transform duration-quick active:scale-[0.97]"
                    >
                      Bekijk fles
                      <ChevronRightIcon size={16} />
                    </Link>
                    {others > 1 && (
                      <button
                        type="button"
                        onClick={() => setTurn((t) => (t + 1) % others)}
                        className="h-11 text-small font-medium text-hero-ink underline decoration-hero-ink/40 underline-offset-4"
                      >
                        Iets anders
                      </button>
                    )}
                  </div>
                </div>
                <Link
                  href={wineHref(pick.id)}
                  tabIndex={-1}
                  aria-hidden="true"
                  className="absolute -top-8 right-1 block h-[15rem] w-[7.5rem] @4xl/frame:-top-14 @4xl/frame:right-6 @4xl/frame:h-[19rem] @4xl/frame:w-[9rem]"
                >
                  <span className="absolute inset-x-2 bottom-1 h-3 rounded-[50%] bg-black/45 blur-[6px]" />
                  <ProtoPortraitBare wine={pick} />
                </Link>
              </>
            ) : (
              <div className="relative py-4">
                <p
                  id="tonight"
                  className="text-micro font-semibold uppercase tracking-[0.18em] text-hero-gold"
                >
                  Vanavond
                </p>
                <h2 className="mt-2 font-display text-[2rem] leading-[1.04]">
                  Je flessen zijn nog jong
                </h2>
                <p className="mt-2 text-small text-hero-ink/85">
                  Geen fles is nu op dronk. Geduld loont.
                </p>
              </div>
            )}
            {/* wide frame: the pill stops short of the bottle, which stands in front of the hero's lower edge */}
            <div className={cn("relative mt-4", pick && "@4xl/frame:mr-44")}>
              <DinnerEntry onDark />
            </div>
          </div>
        </section>

        {/* wide frame: what asks for attention and what came in last sit beside tonight's bottle */}
        <div className="hidden @4xl/frame:mt-10 @4xl/frame:block">
          <p className="eyebrow mb-2">Vraagt je aandacht</p>
          <Attention peak={home.peak} fading={home.fading} />
          <p className="eyebrow mb-1 mt-6">Laatst toegevoegd</p>
          <Recent wines={home.recent.slice(0, 2)} />
        </div>
      </div>

      {/* the collection, already on screen when the page opens */}
      <section aria-labelledby="shelf" className="mt-6">
        <div className="flex items-baseline justify-between px-gutter">
          <h2 id="shelf" className="font-display text-headline leading-none">
            Klaar om te openen
          </h2>
          <Link
            href="/design/prototypes/cellar"
            className="inline-flex items-center gap-1 text-small font-medium text-accent-fg"
          >
            Hele kelder
            <ChevronRightIcon size={14} />
          </Link>
        </div>
        <ul className="scrollbar-none relative mt-1 flex snap-x scroll-px-gutter gap-1 overflow-x-auto px-gutter pb-2 pt-3">
          {shelf.map((wine) => (
            <li key={wine.id} className="w-[6.75rem] shrink-0 snap-start @4xl/frame:w-[8.5rem]">
              <Link
                href={wineHref(wine.id)}
                className="group flex flex-col items-center text-center"
              >
                <ProtoPortrait
                  wine={wine}
                  className="h-28 w-full transition-transform duration-base ease-spring group-hover:-translate-y-1 group-active:-translate-y-1.5 @4xl/frame:h-40"
                />
                <span className="mt-3 line-clamp-2 w-full font-display text-[1.0625rem] leading-[1.12] text-ink">
                  {wine.name}
                </span>
                <span className="mt-1 inline-flex items-center gap-1.5 text-caption text-ink-2">
                  <span
                    aria-hidden="true"
                    className={cn("size-1.5 rounded-full", PHASE_DOT[wine.phase])}
                  />
                  <span className="sr-only">{PHASE_WORDS[wine.phase]}, </span>
                  <span className="tnum">{wine.year}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-5 px-gutter @4xl/frame:hidden">
        <Attention peak={home.peak} fading={home.fading} />
      </div>

      <section aria-labelledby="recent" className="mt-7 px-gutter @4xl/frame:hidden">
        <h2 id="recent" className="font-display text-headline leading-none">
          Laatst toegevoegd
        </h2>
        <div className="mt-2">
          <Recent wines={home.recent} />
        </div>
      </section>
    </div>
  );
}

/** The portrait without its pool of colour: on the burgundy hero the bottle stands in the hero's own light. */
function ProtoPortraitBare({ wine }: { wine: ProtoWine }) {
  return (
    <ProtoPortrait
      wine={wine}
      className="h-full w-full [&>span:first-child]:hidden drop-shadow-[0_14px_18px_rgb(0_0_0/0.35)]"
    />
  );
}

// ---- B --------------------------------------------------------------------------------------------------------

export function HomePrototypeB() {
  const home = useHome();
  const pick = home.picks[0] ?? null;
  // the line-up: tonight's bottle first, then what is ready, then the rest of the cellar
  const lineUp = useMemo(() => {
    const rest = home.inCellar.filter((w) => !home.picks.some((p) => p.id === w.id));
    return [...home.picks, ...rest];
  }, [home.inCellar, home.picks]);
  const [focus, setFocus] = useState<string | null>(null);
  const shown = lineUp.find((w) => w.id === focus) ?? pick ?? lineUp[0] ?? null;
  const row = useRef<HTMLUListElement>(null);

  const choose = (id: string, el: HTMLElement) => {
    setFocus(id);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: calm ? "auto" : "smooth", inline: "nearest", block: "nearest" });
  };

  return (
    <div className="pb-8">
      {/* the cellar window: the collection is the hero */}
      <section
        aria-labelledby="window"
        className="bg-hero relative overflow-hidden rounded-b-[32px] pb-5 text-hero-ink shadow-floating"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(70% 55% at 50% 58%, rgb(255 214 170 / 0.2), transparent 70%)",
          }}
        />
        <header className="relative px-gutter pt-6">
          <p className="text-micro font-semibold uppercase tracking-[0.18em] text-hero-gold">
            {today}
          </p>
          <h1 id="window" className="mt-1 font-display text-display leading-none">
            Goedenavond, {NAME}
          </h1>
        </header>

        <ul
          ref={row}
          aria-label="Je flessen"
          className="scrollbar-none relative mt-1 flex snap-x scroll-px-gutter items-end overflow-x-auto px-gutter pb-3 pt-3"
        >
          {lineUp.map((wine) => {
            const on = wine.id === shown?.id;
            return (
              <li key={wine.id} className="-mr-3 shrink-0 snap-start last:mr-0">
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`${wine.name} ${wine.year}`}
                  onClick={(e) => choose(wine.id, e.currentTarget)}
                  className={cn(
                    "relative block h-48 w-[5.25rem] origin-bottom transition-[transform,opacity,filter] duration-slow ease-cellr",
                    on
                      ? "scale-100 opacity-100"
                      : "scale-[0.82] opacity-55 saturate-[0.8] hover:opacity-80",
                  )}
                >
                  <ProtoPortraitBare wine={wine} />
                </button>
              </li>
            );
          })}
        </ul>
        {/* the shelf they stand on */}
        <span
          aria-hidden="true"
          className="relative -mt-3 block h-2.5"
          style={{
            background: "linear-gradient(180deg, rgb(255 236 210 / 0.38), rgb(0 0 0 / 0.25))",
            boxShadow: "0 12px 18px -4px rgb(0 0 0 / 0.5)",
          }}
        />

        {shown && (
          <div aria-live="polite" className="relative px-gutter pt-5">
            <p className="text-micro font-semibold uppercase tracking-[0.18em] text-hero-gold">
              {shown.id === pick?.id ? "Vanavond" : PHASE_WORDS[shown.phase]}
            </p>
            <div className="mt-1.5 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <h2 className="line-clamp-2 font-display text-[1.75rem] leading-[1.06]">
                  {shown.name}
                </h2>
                <p className="mt-1 truncate text-small text-hero-ink/80">
                  {shown.producer} · <span className="tnum">{shown.year}</span>
                </p>
              </div>
              <Link
                href={wineHref(shown.id)}
                aria-label={`Bekijk ${shown.name}`}
                className="grid size-11 shrink-0 place-items-center rounded-full bg-hero-gold text-[#2b0b14] transition-transform duration-quick active:scale-90"
              >
                <ChevronRightIcon size={20} />
              </Link>
            </div>
            <p className="mt-2 min-h-10 text-small leading-snug text-hero-ink/85">{why(shown)}</p>
            <div className="mt-3">
              <DinnerEntry onDark />
            </div>
          </div>
        )}
      </section>

      <div className="mt-5 px-gutter">
        <Figures bottles={home.bottles} wines={home.inCellar.length} value={home.value} />
      </div>
      <div className="mt-4 px-gutter">
        <Attention peak={home.peak} fading={home.fading} />
      </div>

      <section aria-labelledby="recent-b" className="mt-7 px-gutter">
        <div className="flex items-baseline justify-between">
          <h2 id="recent-b" className="font-display text-headline leading-none">
            Laatst toegevoegd
          </h2>
          <Link
            href="/design/prototypes/cellar"
            className={buttonStyles({ variant: "ghost", size: "sm", className: "-mr-3" })}
          >
            Hele kelder
            <ChevronRightIcon size={14} />
          </Link>
        </div>
        <ul className="mt-1 divide-y divide-hairline">
          {home.recent.map((wine) => (
            <li key={wine.id}>
              <Link href={wineHref(wine.id)} className="flex items-center gap-3 py-3">
                <ProtoPicture
                  wine={wine}
                  className="h-16 w-12 shrink-0 rounded-[10px] ring-1 ring-hairline"
                  bottleClassName="h-[84%]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-title leading-tight">
                    {wine.name}
                  </span>
                  <span className="block truncate text-caption text-ink-2">
                    {wine.producer} · {wine.year}
                  </span>
                </span>
                <PhaseLine phase={wine.phase} className="shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
