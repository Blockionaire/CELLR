"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { nameSize, SlotMap } from "@/features/cellar/bottle-portrait";
import { Button, buttonStyles } from "@/ui/button";
import { Card } from "@/ui/card";
import { ChartFrame } from "@/ui/charts/chart-frame";
import { DrinkWindow, phaseOf } from "@/ui/charts/drink-window";
import { TasteRadar } from "@/ui/charts/taste-radar";
import { cn } from "@/ui/cn";
import { ChevronLeftIcon, CopyIcon, DotsIcon, PinIcon, ShareIcon } from "@/ui/icons";
import { Menu } from "@/ui/menu";
import { RollingNumber } from "@/ui/rolling-number";
import { Segmented } from "@/ui/segmented";
import { Sheet } from "@/ui/sheet";
import { Stars, StarsInput } from "@/ui/stars";
import { Stepper } from "@/ui/stepper";
import { Timeline, TimelineGroup, TimelineItem } from "@/ui/timeline";
import { useToast } from "@/ui/toast";
import {
  euro,
  NOW,
  PHASE_FILL,
  PHASE_LABEL,
  RACKS,
  TYPE_LABEL,
  wineById,
  type ProtoWine,
} from "./data";
import { HeartButton, PhasePill, ProtoPicture } from "./parts";
import { useProtoStore } from "./store";

/**
 * Prototype of the wine page (Redesign 2.0, phase 1c; fictional data). The hero stays; under it the three facts you
 * look for most, then three tabs instead of one long page, a drinking window you can slide through, and one main
 * action at the foot.
 */
type Tab = "overview" | "taste" | "history";

const windowPhases = (w: ProtoWine) =>
  [
    {
      key: "young",
      label: PHASE_LABEL.young,
      from: w.window.start,
      to: w.window.ready - 1,
      fill: PHASE_FILL.young,
    },
    {
      key: "ready",
      label: PHASE_LABEL.ready,
      from: w.window.ready,
      to: w.window.peak - 1,
      fill: PHASE_FILL.ready,
    },
    {
      key: "peak",
      label: PHASE_LABEL.peak,
      from: w.window.peak,
      to: w.window.fade,
      fill: PHASE_FILL.peak,
    },
    {
      key: "fading",
      label: PHASE_LABEL.fading,
      from: w.window.fade + 1,
      to: w.window.end,
      fill: PHASE_FILL.fading,
    },
  ].filter((p) => p.to >= p.from);

const stars = (score: number) =>
  (score / 2).toLocaleString("nl-NL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function WinePrototype({ id }: { id: string | undefined }) {
  const { wines, events, openBottles, rate } = useProtoStore();
  const toast = useToast();
  const wine = wines.find((w) => w.id === id) ?? wineById(id);
  const [tab, setTab] = useState<Tab>("overview");
  const tabs = useRef<HTMLDivElement>(null);
  // A chosen part starts where the eye is: the row of tabs moves up to the top of the screen (smoothly, unless the
  // person asked for less motion), so what changed is in view instead of under the fold.
  const choose = (next: Tab) => {
    setTab(next);
    const row = tabs.current;
    if (!row) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    // on a desktop the prototype scrolls inside its frame, on a phone the page itself does
    const frame = row.closest<HTMLElement>("[data-prototype-scroller]");
    const framed = frame != null && getComputedStyle(frame).overflowY === "auto";
    const top = row.getBoundingClientRect().top - (framed ? frame.getBoundingClientRect().top : 0);
    (framed ? frame : window).scrollBy({ top, behavior });
  };
  const [year, setYear] = useState(NOW);
  const [opening, setOpening] = useState(false);
  const [count, setCount] = useState(1);

  const phases = windowPhases(wine);
  const inYear = phaseOf(phases, year);
  const rack = RACKS.find((r) => r.name === wine.place?.rack);
  const mine = events.filter((e) => e.wineId === wine.id);
  const taste = [
    { key: "body", label: "Body", value: wine.taste.body },
    { key: "tannin", label: "Tannine", value: wine.taste.tannin },
    { key: "acidity", label: "Zuren", value: wine.taste.acidity },
    { key: "fruit", label: "Fruit", value: wine.taste.fruit },
    { key: "oak", label: "Hout", value: wine.taste.oak },
    { key: "sweetness", label: "Zoet", value: wine.taste.sweetness },
  ];

  return (
    <div>
      {/* the hero: the bottle on its stage, the year faint behind it */}
      <div className="relative">
        <ProtoPicture
          wine={wine}
          shared
          year
          className="h-[16.5rem] w-full [--year-size:7.5rem]"
          bottleClassName="h-[84%]"
        />
        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-3 pt-3">
          <Link
            href="/design/prototypes/cellar"
            aria-label="Terug naar de kelder"
            className={cn(
              buttonStyles({ variant: "secondary", size: "icon" }),
              "bg-surface/90 backdrop-blur",
            )}
          >
            <ChevronLeftIcon />
          </Link>
          <div className="flex items-center gap-1">
            <HeartButton wine={wine} />
            <Menu
              label="Meer acties"
              triggerClassName={cn(
                buttonStyles({ variant: "secondary", size: "icon" }),
                "bg-surface/90 backdrop-blur",
              )}
              items={[
                {
                  key: "move",
                  label: "Verplaatsen",
                  icon: <PinIcon size={18} />,
                  onSelect: () =>
                    toast.show("Verplaatsen opent de plekkiezer (niet in dit prototype)."),
                },
                {
                  key: "share",
                  label: "Delen",
                  icon: <ShareIcon size={18} />,
                  onSelect: () => toast.show("Delen gebruikt het deelmenu van je telefoon."),
                },
                {
                  key: "copy",
                  label: "Nog een jaargang toevoegen",
                  icon: <CopyIcon size={18} />,
                  onSelect: () => toast.show("Opent 'Fles toevoegen' met deze wijn ingevuld."),
                },
                {
                  key: "remove",
                  label: "Wijn verwijderen",
                  tone: "danger",
                  onSelect: () => toast.show("Verwijderen vraagt altijd eerst om bevestiging."),
                },
              ]}
            >
              <DotsIcon />
            </Menu>
          </div>
        </div>
      </div>

      <div className="px-gutter">
        <div className="pt-5 text-center">
          <p className="eyebrow">{wine.producer}</p>
          <h1 className={cn("mt-1.5 font-display text-balance", nameSize(wine.name))}>
            {wine.name}
          </h1>
          <p className="mt-2 text-body text-ink-2">
            <span className="font-display text-title text-accent-fg">{wine.year}</span> ·{" "}
            {wine.region}, {wine.country}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <PhasePill phase={wine.phase} size="md" />
          </div>
        </div>

        {/* the three facts looked for most */}
        <dl className="mt-5 grid grid-cols-3 gap-2">
          <Card variant="tile" padding="sm" className="text-center">
            <dt className="text-caption text-ink-2">Flessen</dt>
            <dd className="figure mt-0.5 text-headline">
              <RollingNumber value={wine.bottles} locale="nl" />
            </dd>
          </Card>
          <Card variant="tile" padding="sm" className="flex flex-col items-center text-center">
            <dt className="text-caption text-ink-2">Plek</dt>
            <dd className="mt-1 flex flex-1 flex-col items-center justify-center gap-1.5">
              {wine.place && rack ? (
                <>
                  <SlotMap
                    rows={rack.rows}
                    cols={rack.cols}
                    row={wine.place.row}
                    col={wine.place.col}
                  />
                  <span className="text-caption leading-tight text-ink-2">
                    {wine.place.rack}, rij {wine.place.row}
                  </span>
                </>
              ) : (
                <span className="text-small text-ink-2">Nog geen</span>
              )}
            </dd>
          </Card>
          <Card variant="tile" padding="sm" className="text-center">
            <dt className="text-caption text-ink-2">Jouw score</dt>
            <dd className="mt-0.5">
              {wine.rating ? (
                <>
                  <span className="figure block text-headline">{stars(wine.rating)}</span>
                  <span className="sr-only">van de 5 sterren</span>
                </>
              ) : (
                <span className="block pt-1.5 text-small text-ink-2">Nog niet</span>
              )}
            </dd>
          </Card>
        </dl>

        <div ref={tabs} className="pt-5">
          <Segmented
            layout="block"
            label="Onderdeel van de wijnpagina"
            value={tab}
            onChange={choose}
            options={[
              { value: "overview", label: "Overzicht" },
              { value: "taste", label: "Smaak" },
              { value: "history", label: "Geschiedenis" },
            ]}
          />
        </div>

        {tab === "overview" && (
          <div key="overview" className="ds-panel-in mt-4 flex flex-col gap-4">
            <Card>
              <ChartFrame
                as="h2"
                title="Wanneer drinken"
                description="Schuif om vooruit te kijken"
                tableLabel="Tabel"
                readout={
                  <>
                    <span className="font-medium text-ink">{year === NOW ? "Nu" : year}:</span>{" "}
                    {inYear ? inYear.label.toLowerCase() : "buiten het drinkvenster"}
                  </>
                }
                table={{
                  caption: "Drinkvenster",
                  columns: ["Stadium", "Van", "Tot en met"],
                  rows: phases.map((p) => [p.label, p.from, p.to]),
                }}
              >
                <DrinkWindow
                  label="Jaar om te bekijken"
                  phases={phases}
                  now={NOW}
                  nowLabel="Nu"
                  year={year}
                  onYearChange={setYear}
                />
              </ChartFrame>
            </Card>
            <Card>
              <h2 className="text-body font-medium">Past bij</h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {wine.pairs.map((dish) => (
                  <li
                    key={dish}
                    className="rounded-full bg-raised px-3 py-1.5 text-small text-ink-2"
                  >
                    {dish}
                  </li>
                ))}
              </ul>
              <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t border-hairline pt-4 text-small">
                <dt className="text-ink-3">Type</dt>
                <dd>{TYPE_LABEL[wine.type]}</dd>
                <dt className="text-ink-3">Druiven</dt>
                <dd>{wine.grapes}</dd>
                <dt className="text-ink-3">Betaald</dt>
                <dd>{euro(wine.price)} per fles</dd>
                <dt className="text-ink-3">In huis sinds</dt>
                <dd>{wine.added}</dd>
              </dl>
            </Card>
          </div>
        )}

        {tab === "taste" && (
          <div key="taste" className="ds-panel-in mt-4 flex flex-col gap-4">
            <Card>
              <h2 className="text-body font-medium">Jouw oordeel</h2>
              <div className="mt-2">
                <StarsInput
                  digitKeys
                  label="Jouw score"
                  value={wine.rating}
                  onChange={(score) => rate(wine.id, score)}
                  optionLabel={(score) => `${stars(score)} sterren`}
                  emptyLabel="Nog geen score"
                />
              </div>
              {wine.note ? (
                <blockquote className="mt-3 border-l-2 border-hairline pl-3 font-display text-title italic text-ink-2">
                  {wine.note}
                </blockquote>
              ) : (
                <p className="mt-3 text-small text-ink-3">Nog geen proefnotitie.</p>
              )}
            </Card>
            {wine.rating === null ? (
              <Card variant="ghost">
                <h2 className="text-body font-medium">Smaakprofiel</h2>
                <p className="mt-1 text-small text-ink-2">
                  Nog leeg. Het profiel komt uit jouw eigen proefnotities en wordt nooit geschat:
                  geef een score om te beginnen.
                </p>
              </Card>
            ) : (
              <Card>
                <ChartFrame
                  as="h2"
                  title="Smaakprofiel"
                  description="Uit jouw proefnotities, van 1 tot 5"
                  tableLabel="Tabel"
                  table={{
                    caption: "Smaakprofiel",
                    columns: ["Kenmerk", "Score (1 tot 5)"],
                    rows: taste.map((a) => [a.label, a.value]),
                  }}
                >
                  <TasteRadar
                    label="Smaakprofiel"
                    axes={taste}
                    describe={(a) => `${a.label} ${a.value} van 5`}
                    size={232}
                    className="mx-auto"
                  />
                </ChartFrame>
              </Card>
            )}
          </div>
        )}

        {tab === "history" && (
          <div key="history" className="ds-panel-in mt-4">
            <Timeline label={`Geschiedenis van ${wine.name}`}>
              {mine.length > 0 && (
                <TimelineGroup title="Vandaag">
                  {mine.map((e) => (
                    <TimelineItem key={e.id} tone="accent" title={e.title} meta={e.meta} />
                  ))}
                </TimelineGroup>
              )}
              <TimelineGroup title="Eerder">
                {wine.rating && (
                  <TimelineItem title="Geproefd en beoordeeld" meta="Vorig jaar">
                    <Stars
                      score={wine.rating}
                      size={14}
                      label={`${stars(wine.rating)} van de 5 sterren`}
                    />
                  </TimelineItem>
                )}
                {wine.window.ready <= NOW && (
                  <TimelineItem
                    tone="ready"
                    title="Kwam op dronk"
                    meta={String(wine.window.ready)}
                  />
                )}
                <TimelineItem
                  title="Toegevoegd aan je kelder"
                  meta={`${wine.added} · ${euro(wine.price)} per fles`}
                />
              </TimelineGroup>
            </Timeline>
          </div>
        )}
      </div>

      {/* one main action, always in reach, above the tab bar */}
      <div className="sticky bottom-[calc(var(--nav-height)+0.5rem)] z-20 mt-6 px-gutter">
        <div className="flex items-center gap-2 rounded-full bg-surface/90 p-1.5 shadow-floating backdrop-blur-xl">
          <Button
            block
            disabled={wine.bottles === 0}
            onClick={() => {
              setCount(1);
              setOpening(true);
            }}
          >
            {wine.bottles === 0 ? "Geen flessen meer" : "Open een fles"}
          </Button>
        </div>
      </div>

      <Sheet
        open={opening}
        onClose={() => setOpening(false)}
        title="Fles openen"
        description={wine.name}
        closeLabel="Sluiten"
        footer={
          <Button
            size="lg"
            block
            onClick={() => {
              openBottles(wine.id, count);
              setOpening(false);
              setTab("history");
              toast.show(
                count === 1
                  ? "Proost. Eén fles uit je kelder."
                  : `Proost. ${count} flessen uit je kelder.`,
              );
            }}
          >
            {count === 1 ? "Open 1 fles" : `Open ${count} flessen`}
          </Button>
        }
      >
        <div className="flex items-center justify-between gap-4 py-3">
          <span className="text-body">Hoeveel flessen?</span>
          <Stepper
            label="Aantal flessen"
            value={count}
            onChange={setCount}
            min={1}
            max={Math.max(1, wine.bottles)}
          />
        </div>
        <p className="pb-2 text-small text-ink-2">
          Daarna{" "}
          {wine.bottles - count === 0
            ? "heb je er geen meer"
            : `liggen er nog ${wine.bottles - count}`}
          {wine.place ? ` in ${wine.place.rack}` : ""}. Een proefnotitie kun je later toevoegen.
        </p>
      </Sheet>
    </div>
  );
}
