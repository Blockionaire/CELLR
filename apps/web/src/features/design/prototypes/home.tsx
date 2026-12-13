"use client";

import Link from "next/link";
import { useState } from "react";
import { Banner } from "@/ui/banner";
import { Button, buttonStyles } from "@/ui/button";
import { cardStyles } from "@/ui/card";
import { CameraIcon, ProfileIcon, SommelierIcon } from "@/ui/icons";
import { RollingNumber } from "@/ui/rolling-number";
import { SectionHeader } from "@/ui/section-header";
import { Timeline, TimelineItem } from "@/ui/timeline";
import { useToast } from "@/ui/toast";
import { euro, NOW, totalBottles, totalValue, windowLine, type ProtoWine } from "./data";
import { PhasePill, ProtoPicture, wineHref } from "./parts";
import { useProtoStore } from "./store";

/**
 * Prototype of Home (Redesign 2.0, phase 1c; fictional data). The first thing on the screen is a bottle: the one to
 * open tonight, with the reason in plain words. Then the cellar in three numbers, a shelf of bottles that are ready,
 * and one calm line for what needs attention.
 */

/** Tonight's candidates: in their window, the ones at their best first, then the ones you have most of. */
const tonight = (wines: readonly ProtoWine[]) =>
  wines
    .filter((w) => w.bottles > 0 && (w.phase === "peak" || w.phase === "ready"))
    .sort(
      (a, b) => Number(b.phase === "peak") - Number(a.phase === "peak") || b.bottles - a.bottles,
    );

export function HomePrototype() {
  const { wines, events, openBottles } = useProtoStore();
  const toast = useToast();
  const [pick, setPick] = useState(0);

  const candidates = tonight(wines);
  const hero = candidates[pick % Math.max(1, candidates.length)];
  const ready = wines.filter((w) => w.bottles > 0 && (w.phase === "ready" || w.phase === "peak"));
  const fading = wines.filter((w) => w.bottles > 0 && w.phase === "fading");
  const bottles = totalBottles(wines);
  const readyBottles = totalBottles(ready);

  return (
    <div className="px-gutter">
      <header className="flex items-end justify-between gap-4 pb-4 pt-6">
        <div className="min-w-0">
          <p className="eyebrow">Donderdag 10 december</p>
          <h1 className="mt-1 font-display text-display leading-none">Goedenavond</h1>
        </div>
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-raised text-ink-2"
        >
          <ProfileIcon size={22} />
        </span>
      </header>

      {/* the bottle of tonight */}
      {hero ? (
        <section
          aria-labelledby="tonight"
          className={cardStyles({ variant: "hero", padding: "none", className: "overflow-hidden" })}
        >
          <div className="flex items-stretch">
            <div className="min-w-0 flex-1 p-card pr-2">
              <p className="text-caption font-medium uppercase tracking-[0.14em] text-hero-gold">
                Vanavond
              </p>
              <h2
                id="tonight"
                key={hero.id}
                className="ds-panel-in mt-2 font-display text-headline leading-[1.08] text-balance"
              >
                {hero.name}
              </h2>
              <p className="mt-1 text-small opacity-85">
                {hero.producer} · {hero.year}
              </p>
              <p className="mt-3 text-small opacity-90">
                {windowLine(hero)}. Je hebt er{" "}
                {hero.bottles === 1 ? "nog één" : `nog ${hero.bottles}`}
                {hero.place ? `, in ${hero.place.rack}` : ""}.
              </p>
            </div>
            <Link
              href={wineHref(hero.id)}
              aria-label={`Bekijk ${hero.name}`}
              className="relative w-[7.5rem] shrink-0 self-stretch"
            >
              <ProtoPicture
                key={hero.id}
                wine={hero}
                shared
                className="ds-panel-in absolute inset-0 bg-transparent!"
                bottleClassName="h-[86%] drop-shadow-[0_10px_18px_rgb(0_0_0/0.45)]"
              />
            </Link>
          </div>
          <div className="flex items-center gap-2 px-card pb-card">
            <Button
              className="bg-hero-gold text-[#2a0f16] hover:brightness-105"
              onClick={() => {
                openBottles(hero.id, 1);
                toast.show("Proost. Eén fles minder in je kelder.");
              }}
            >
              Open deze fles
            </Button>
            {candidates.length > 1 && (
              <Button
                variant="ghost"
                className="text-hero-ink hover:bg-white/10"
                onClick={() => setPick((n) => n + 1)}
              >
                Iets anders
              </Button>
            )}
          </div>
        </section>
      ) : (
        <Banner title="Geen fles op dronk vanavond">Je flessen zijn nog jong. Geduld loont.</Banner>
      )}

      {/* the cellar in three numbers; each leads to Insights */}
      <ul aria-label="Je kelder in cijfers" className="mt-4 grid grid-cols-3 gap-2">
        {(
          [
            ["Flessen", <RollingNumber key="n" value={bottles} locale="nl" />],
            ["Nu op dronk", <RollingNumber key="n" value={readyBottles} locale="nl" />],
            ["Waarde", <RollingNumber key="n" value={totalValue(wines)} format={euro} />],
          ] as const
        ).map(([label, figure]) => (
          <li key={label}>
            <Link
              href="/design/prototypes/insights"
              className={cardStyles({
                interactive: true,
                padding: "none",
                className: "block px-3 py-3",
              })}
            >
              <span className="block truncate text-caption text-ink-2">{label}</span>
              <span className="figure mt-0.5 block text-headline">{figure}</span>
            </Link>
          </li>
        ))}
      </ul>

      {fading.length > 0 && (
        <Banner
          className="mt-4"
          tone="warning"
          title={
            fading.length === 1
              ? "Eén wijn is over zijn hoogtepunt"
              : `${fading.length} wijnen zijn over hun hoogtepunt`
          }
          action={
            <Link
              href="/design/prototypes/cellar"
              className={buttonStyles({ variant: "secondary", size: "sm" })}
            >
              Bekijk ze
            </Link>
          }
        >
          {fading.map((w) => w.name).join(" en ")}. Drink ze binnenkort.
        </Banner>
      )}

      {/* a shelf you can touch */}
      <SectionHeader
        className="mt-section"
        title="Nu op dronk"
        count={ready.length}
        action={
          <Link
            href="/design/prototypes/cellar"
            className={buttonStyles({ variant: "ghost", size: "sm" })}
          >
            Alles
          </Link>
        }
      />
      <ul
        aria-label="Wijnen die nu op dronk zijn"
        className="-mx-gutter mt-3 flex snap-x scroll-px-gutter gap-3 overflow-x-auto px-gutter pb-2 scrollbar-none"
      >
        {ready.map((wine) => (
          <li key={wine.id} className="w-[8.75rem] shrink-0 snap-start">
            <Link href={wineHref(wine.id)} className="group block">
              <ProtoPicture
                wine={wine}
                // the hero already carries this wine's bottle into its page
                shared={wine.id !== hero?.id}
                className="aspect-[4/5] w-full rounded-card transition-transform duration-quick ease-cellr group-active:scale-[0.97]"
                bottleClassName="h-[80%]"
              />
              <span className="mt-2 block truncate font-display text-title leading-tight">
                {wine.name}
              </span>
              <span className="block truncate text-caption text-ink-3">
                {wine.producer} · {wine.year}
              </span>
              <span className="mt-1.5 block">
                <PhasePill phase={wine.phase} />
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {/* two ways in */}
      <div className="mt-section grid grid-cols-2 gap-3">
        <Link
          href="/design/prototypes/scan"
          className={cardStyles({ variant: "tile", interactive: true, padding: "sm" })}
        >
          <CameraIcon className="text-accent-fg" />
          <span className="mt-2 block text-body font-medium">Scan een fles</span>
          <span className="block text-small text-ink-2">Etiket erop, klaar</span>
        </Link>
        <Link
          href="/design/prototypes/sommelier"
          className={cardStyles({ variant: "tile", interactive: true, padding: "sm" })}
        >
          <SommelierIcon className="text-accent-fg" />
          <span className="mt-2 block text-body font-medium">Vraag de sommelier</span>
          <span className="block text-small text-ink-2">Wat past bij het eten?</span>
        </Link>
      </div>

      <SectionHeader className="mt-section" title="Laatst gebeurd" />
      <Timeline label="Laatste gebeurtenissen in je kelder" className="mt-4">
        {events.slice(0, 2).map((e) => (
          <TimelineItem key={e.id} tone="accent" title={e.title} meta={e.meta}>
            {wines.find((w) => w.id === e.wineId)?.name}
          </TimelineItem>
        ))}
        <TimelineItem tone="accent" title="Twee flessen toegevoegd" meta={`December ${NOW - 1}`}>
          Blanc de Blancs Extra Brut
        </TimelineItem>
        <TimelineItem title="Vijf flessen toegevoegd" meta={`April ${NOW - 1}`}>
          Johanniter Barrique
        </TimelineItem>
        <TimelineItem title="Eén fles geopend" meta={`Maart ${NOW - 1} · bij de zondagse stoof`}>
          Grand Vin
        </TimelineItem>
      </Timeline>
    </div>
  );
}
