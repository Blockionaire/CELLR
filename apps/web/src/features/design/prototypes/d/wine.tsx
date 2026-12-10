"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { WineType } from "@cellr/domain";
import { nameSize, SlotMap } from "@/features/cellar/bottle-portrait";
import { Button, buttonStyles } from "@/ui/button";
import { ChartFrame } from "@/ui/charts/chart-frame";
import { DrinkWindow, phaseOf } from "@/ui/charts/drink-window";
import { TasteRadar } from "@/ui/charts/taste-radar";
import { cn } from "@/ui/cn";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DotsIcon,
  PinIcon,
  SommelierIcon,
  StarIcon,
} from "@/ui/icons";
import { Sheet } from "@/ui/sheet";
import { Stars, StarsInput } from "@/ui/stars";
import { Stepper } from "@/ui/stepper";
import { Timeline, TimelineGroup, TimelineItem } from "@/ui/timeline";
import { useToast } from "@/ui/toast";
import { euro, NOW, PHASE_FILL, TYPE_LABEL, wineById, type ProtoWine } from "../data";
import { HeartButton } from "../parts";
import { useProtoStore } from "../store";
import { PHASE_WORDS, PhaseWordsPill, ProtoPortrait, windowWords } from "./bits";
import { bottlePlaces, placeWords, PROTO_RACKS } from "./rack-data";

/**
 * The wine page, two variants (Phase 1d). The hero is the one the app has today, kept as it is: the bottle in a
 * pool of its own colour, the year faint and large behind it, the house in small capitals, the name in the display
 * face, then the facts at a glance. What changes is everything under it, which today is one long page without a
 * way to jump:
 *
 *  A. anchors: the same long page, with a row of section names that sticks under the top edge, shows where you are
 *     and jumps where you tap;
 *  B. tabs: three tabs, one part of the page on screen at a time.
 *
 * FICTIONAL: the serving advice and aromas below are made up for the prototype (derived from the wine's type); in
 * the app they come from the wine's written profile, with its sources and confidence, and are shown only when there.
 */
const SERVING: Record<WineType, { temp: string; decant: string; glass: string }> = {
  red: { temp: "16–18 °C", decant: "30 minuten", glass: "Bordeauxglas" },
  white: { temp: "8–10 °C", decant: "Niet nodig", glass: "Wittewijnglas" },
  rose: { temp: "8–10 °C", decant: "Niet nodig", glass: "Wittewijnglas" },
  sparkling: { temp: "6–8 °C", decant: "Niet nodig", glass: "Tulpglas" },
  orange: { temp: "12–14 °C", decant: "15 minuten", glass: "Wittewijnglas" },
  dessert: { temp: "8–10 °C", decant: "Niet nodig", glass: "Dessertwijnglas" },
  fortified: { temp: "14–16 °C", decant: "Niet nodig", glass: "Portglas" },
};
const AROMAS: Record<WineType, string[]> = {
  red: ["Zwarte bes", "Cederhout", "Tabak", "Pruim"],
  white: ["Limoen", "Groene appel", "Natte steen"],
  rose: ["Aardbei", "Grapefruit", "Kruiden"],
  sparkling: ["Brioche", "Citroen", "Amandel"],
  orange: ["Abrikoos", "Thee", "Sinaasappelschil"],
  dessert: ["Honing", "Abrikoos", "Saffraan"],
  fortified: ["Vijg", "Cacao", "Noten"],
};
/** The one wine the prototype pretends has a label photo, to show the hero's print as the app shows it. */
const WITH_PRINT = "hautes-pierres-2016";

const windowPhases = (w: ProtoWine) =>
  [
    {
      key: "young",
      label: PHASE_WORDS.young,
      from: w.window.start,
      to: w.window.ready - 1,
      fill: PHASE_FILL.young,
    },
    {
      key: "ready",
      label: PHASE_WORDS.ready,
      from: w.window.ready,
      to: w.window.peak - 1,
      fill: PHASE_FILL.ready,
    },
    {
      key: "peak",
      label: PHASE_WORDS.peak,
      from: w.window.peak,
      to: w.window.fade,
      fill: PHASE_FILL.peak,
    },
    {
      key: "fading",
      label: PHASE_WORDS.fading,
      from: w.window.fade + 1,
      to: w.window.end,
      fill: PHASE_FILL.fading,
    },
  ].filter((p) => p.to >= p.from);

const stars = (score: number) =>
  (score / 2).toLocaleString("nl-NL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const SECTIONS = [
  { key: "drink", label: "Drinken" },
  { key: "taste", label: "Smaak" },
  { key: "food", label: "Bij het eten" },
  { key: "cellar", label: "In je kelder" },
  { key: "notes", label: "Oordeel" },
  { key: "about", label: "Over de wijn" },
  { key: "history", label: "Geschiedenis" },
] as const;
type SectionKey = (typeof SECTIONS)[number]["key"];

const TABS: ReadonlyArray<{ key: string; label: string; sections: readonly SectionKey[] }> = [
  { key: "drink", label: "Drinken", sections: ["drink", "food"] },
  { key: "wine", label: "De wijn", sections: ["taste", "notes", "about"] },
  { key: "cellar", label: "In je kelder", sections: ["cellar", "history"] },
];

/** The scroller a prototype lives in: its frame on a desktop, the window on a phone. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  const frame = el.closest<HTMLElement>("[data-prototype-scroller]");
  return frame && getComputedStyle(frame).overflowY === "auto" ? frame : null;
}
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function WinePrototype1d({ id, nav }: { id: string | undefined; nav: "anchors" | "tabs" }) {
  const { wines, events, openBottles, rate } = useProtoStore();
  const toast = useToast();
  const wine = wines.find((w) => w.id === id) ?? wineById(id);
  const [year, setYear] = useState(NOW);
  const [opening, setOpening] = useState(false);
  const [count, setCount] = useState(1);
  const [tab, setTab] = useState("drink");
  const [at, setAt] = useState<SectionKey>("drink");
  const body = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  // the actions sit under the facts, as on today's page; a floating copy appears only once they have scrolled away
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!actions.current) return;
    const seen = new IntersectionObserver(
      ([entry]) => setAway(entry ? !entry.isIntersecting : false),
      {
        root: scrollerOf(actions.current),
      },
    );
    seen.observe(actions.current);
    return () => seen.disconnect();
  }, []);
  const open = () => {
    setCount(1);
    setOpening(true);
  };

  // A: which section is under the sticky row, so the row can say where you are
  useEffect(() => {
    if (nav !== "anchors" || !body.current) return;
    const root = scrollerOf(body.current);
    const seen = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setAt(top.target.id.replace("s-", "") as SectionKey);
      },
      { root, rootMargin: "-64px 0px -65% 0px" },
    );
    body.current.querySelectorAll("section[id^='s-']").forEach((s) => seen.observe(s));
    return () => seen.disconnect();
  }, [nav]);

  const jump = (key: SectionKey) => {
    setAt(key);
    document
      .getElementById(`s-${key}`)
      ?.scrollIntoView({ behavior: calm() ? "auto" : "smooth", block: "start" });
  };
  const chooseTab = (key: string) => {
    setTab(key);
    const row = body.current?.querySelector<HTMLElement>("[role=tablist]");
    if (!row) return;
    const frame = scrollerOf(row);
    const top = row.getBoundingClientRect().top - (frame ? frame.getBoundingClientRect().top : 0);
    if (top < 0) (frame ?? window).scrollBy({ top, behavior: calm() ? "auto" : "smooth" });
  };

  const phases = windowPhases(wine);
  const inYear = phaseOf(phases, year);
  const rack = PROTO_RACKS.find((r) => r.name === wine.place?.rack);
  const mine = events.filter((e) => e.wineId === wine.id);
  const serving = SERVING[wine.type];
  const taste = [
    // the four scales a wine profile really has, under the names the app gives them today
    { key: "body", label: "Body", value: wine.taste.body },
    { key: "tannin", label: "Tannine", value: wine.taste.tannin },
    { key: "acidity", label: "Zuurgraad", value: wine.taste.acidity },
    { key: "sweetness", label: "Zoetheid", value: wine.taste.sweetness },
  ];
  const print = wine.id === WITH_PRINT;

  const parts: Record<SectionKey, ReactNode> = {
    drink: (
      <Part id="drink" title="Wanneer drinken" lead={windowWords(wine)}>
        <ChartFrame
          title="Drinkvenster"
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
        <dl className="mt-5 grid grid-cols-3 divide-x divide-hairline rounded-tile bg-surface py-3 text-center shadow-raised ring-1 ring-hairline">
          <Serve label="Serveren" value={serving.temp} />
          <Serve label="Karaf" value={serving.decant} />
          <Serve label="Glas" value={serving.glass} />
        </dl>
        <Source>Schatting op basis van de stijl van deze wijn, geen meting.</Source>
      </Part>
    ),
    taste: (
      <Part id="taste" title="Smaak">
        <div className="@lg/frame:flex @lg/frame:items-center @lg/frame:gap-8">
          <ChartFrame
            title="Structuur"
            description="Van 1 tot 5"
            tableLabel="Tabel"
            table={{
              caption: "Smaakprofiel",
              columns: ["Kenmerk", "Score (1 tot 5)"],
              rows: taste.map((a) => [a.label, a.value]),
            }}
            className="@lg/frame:flex-1"
          >
            <TasteRadar
              label="Smaakprofiel"
              axes={taste}
              describe={(a) => `${a.label} ${a.value} van 5`}
              size={224}
              className="mx-auto"
            />
          </ChartFrame>
          <div className="mt-4 @lg/frame:mt-0 @lg/frame:flex-1">
            <h3 className="eyebrow">Aroma’s</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {AROMAS[wine.type].map((a) => (
                <li
                  key={a}
                  className="rounded-full bg-surface px-3 py-1.5 text-small shadow-raised ring-1 ring-hairline"
                >
                  {a}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <Source>
          Uit het wijnprofiel. Een inschatting van de stijl, geen oordeel over deze fles.
        </Source>
      </Part>
    ),
    food: (
      <Part id="food" title="Bij het eten">
        <ul className="flex flex-wrap gap-2">
          {wine.pairs.map((dish) => (
            <li
              key={dish}
              className="rounded-full bg-surface px-3.5 py-2 text-small shadow-raised ring-1 ring-hairline"
            >
              {dish}
            </li>
          ))}
        </ul>
        <Link
          href="/design/prototypes/sommelier"
          className="mt-4 flex items-center gap-3 rounded-tile bg-accent/[0.07] px-4 py-3 text-small text-ink"
        >
          <SommelierIcon size={20} className="shrink-0 text-accent-fg" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">Iets anders op tafel?</span>
            <span className="block text-ink-2">Vraag de sommelier of deze fles erbij past.</span>
          </span>
          <ChevronRightIcon size={16} className="shrink-0 text-ink-2" />
        </Link>
      </Part>
    ),
    cellar: (
      <Part id="cellar" title="In je kelder">
        <div className="flex items-center gap-4 rounded-tile bg-surface p-4 shadow-raised ring-1 ring-hairline">
          <div className="min-w-0 flex-1">
            <p className="font-display text-headline leading-none tnum">
              {wine.bottles}
              <span className="ml-2 font-sans text-small text-ink-2">
                {wine.bottles === 1 ? "fles" : "flessen"}
              </span>
            </p>
            <p className="mt-2 flex items-center gap-1.5 text-small text-ink">
              <PinIcon size={14} className="shrink-0 text-bronze" />
              {wine.place && rack ? `${rack.name}, ${placeWords(wine, rack)}` : "Nog geen plek"}
            </p>
            {wine.place && (
              <Link
                href="/design/prototypes/racks"
                className="mt-2 inline-flex items-center gap-1 text-small font-medium text-accent-fg"
              >
                Toon in het rek
                <ChevronRightIcon size={14} />
              </Link>
            )}
          </div>
          {wine.place && rack && (
            <SlotMap
              rows={rack.rows}
              cols={rack.cols}
              row={wine.place.row}
              col={wine.place.col}
              className="shrink-0"
            />
          )}
        </div>
        {wine.place && rack && wine.bottles > 1 && (
          <div className="mt-4">
            <h3 className="eyebrow">Fles voor fles</h3>
            <ol className="mt-2 flex flex-wrap gap-2">
              {bottlePlaces(wine, rack).map((p, i) => (
                <li
                  key={`${p.row}-${p.col}`}
                  className="rounded-full bg-surface px-3 py-1.5 text-small shadow-raised ring-1 ring-hairline"
                >
                  <span className="sr-only">Fles {i + 1}: </span>
                  rij <span className="tnum">{p.row}</span>, plek{" "}
                  <span className="tnum">{p.col}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-small">
          <dt className="text-ink-2">Betaald</dt>
          <dd className="tnum">{euro(wine.price)} per fles</dd>
          <dt className="text-ink-2">In huis sinds</dt>
          <dd>{wine.added}</dd>
        </dl>
      </Part>
    ),
    notes: (
      <Part id="notes" title="Jouw oordeel">
        <StarsInput
          digitKeys
          label="Jouw score"
          value={wine.rating}
          onChange={(score) => rate(wine.id, score)}
          optionLabel={(score) => `${stars(score)} sterren`}
          emptyLabel="Nog geen score"
        />
        {wine.note ? (
          <figure className="mt-4">
            <blockquote className="font-display text-[1.375rem] italic leading-snug text-ink text-pretty">
              “{wine.note}”
            </blockquote>
            <figcaption className="mt-2 text-caption text-ink-2">
              Jouw proefnotitie · vorig jaar
            </figcaption>
          </figure>
        ) : (
          <p className="mt-3 text-small text-ink-2">
            Nog geen proefnotitie. Die schrijf je wanneer je een fles opent.
          </p>
        )}
        <Source>
          Alleen scores en notities van je eigen huishouden. CELLR toont geen scores van critici.
        </Source>
      </Part>
    ),
    about: (
      <Part id="about" title="Over deze wijn">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-small">
          <dt className="text-ink-2">Stijl</dt>
          <dd>{TYPE_LABEL[wine.type]}</dd>
          <dt className="text-ink-2">Druiven</dt>
          <dd>{wine.grapes}</dd>
          <dt className="text-ink-2">Regio</dt>
          <dd>{wine.region}</dd>
          <dt className="text-ink-2">Land</dt>
          <dd>{wine.country}</dd>
        </dl>
      </Part>
    ),
    history: (
      <Part id="history" title="Geschiedenis">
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
            <TimelineItem
              title="Toegevoegd aan je kelder"
              meta={`${wine.added} · ${euro(wine.price)} per fles`}
            />
          </TimelineGroup>
        </Timeline>
      </Part>
    ),
  };

  const tabKeys = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = TABS.findIndex((t) => t.key === tab);
    const next =
      e.key === "ArrowRight"
        ? TABS[(i + 1) % TABS.length]
        : e.key === "ArrowLeft"
          ? TABS[(i + TABS.length - 1) % TABS.length]
          : e.key === "Home"
            ? TABS[0]
            : e.key === "End"
              ? TABS[TABS.length - 1]
              : undefined;
    if (!next) return;
    e.preventDefault();
    chooseTab(next.key);
    e.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>(`[data-tab="${next.key}"]`)
      ?.focus();
  };

  return (
    <div className="@4xl/frame:mx-auto @4xl/frame:grid @4xl/frame:max-w-5xl @4xl/frame:grid-cols-[21rem_minmax(0,1fr)] @4xl/frame:items-start @4xl/frame:gap-10 @4xl/frame:px-gutter">
      <header className="@4xl/frame:sticky @4xl/frame:top-0 @4xl/frame:pb-8">
        {/* the hero of today's wine page, unchanged */}
        <div className="relative">
          <div className="relative flex h-[21rem] items-end justify-center overflow-hidden pb-1">
            <span
              aria-hidden="true"
              data-year={wine.year}
              className="pointer-events-none absolute inset-x-0 top-8 select-none text-center font-display text-[8.5rem] leading-none text-ink/[0.06] before:content-[attr(data-year)]"
            />
            <div className="relative">
              <ProtoPortrait
                wine={wine}
                className={cn("h-[17.5rem] w-[12rem]", print && "[&>svg]:-translate-x-[30%]")}
              />
              {print && <LabelPrint wine={wine} />}
            </div>
          </div>
          <Link
            href="/design/prototypes/cellar"
            aria-label="Terug naar de kelder"
            className="absolute left-4 top-3 z-10 grid size-11 place-items-center rounded-full bg-surface/80 text-ink shadow-raised backdrop-blur-sm transition-transform duration-200 ease-spring active:scale-90"
          >
            <ChevronLeftIcon size={20} />
          </Link>
          <HeartButton wine={wine} className="absolute right-4 top-3 z-10" />
        </div>

        <div className="mt-5 px-gutter text-center">
          <p className="text-caption font-medium uppercase tracking-[0.16em] text-bronze">
            {wine.producer}
          </p>
          <h1
            className={cn(
              "mx-auto mt-2 max-w-[22ch] break-words font-display text-ink text-balance",
              nameSize(wine.name, "page"),
            )}
          >
            {wine.name}
          </h1>
          <p className="mx-auto mt-3 flex flex-wrap items-baseline justify-center gap-x-2 text-body text-ink-2">
            <span className="font-display text-headline leading-none text-accent-fg tnum">
              {wine.year}
            </span>
            <span>
              {wine.region}, {wine.country}
            </span>
          </p>
          <p className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-small text-ink-2">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full"
                style={{ background: `var(--wine-${wine.type})` }}
              />
              {TYPE_LABEL[wine.type]}
            </span>
            <PhaseWordsPill phase={wine.phase} />
            {wine.rating !== null && (
              <span className="inline-flex items-center gap-1.5 tnum">
                <StarIcon size={15} fill="currentColor" className="text-accent-fg" />
                {stars(wine.rating)}
              </span>
            )}
          </p>
        </div>

        <dl
          aria-label="In één oogopslag"
          className="mx-gutter mt-6 grid grid-cols-2 gap-x-4 gap-y-4 border-y border-hairline py-4"
        >
          <Glance label="Flessen" value={String(wine.bottles)} />
          <Glance label="Waar" value={wine.place?.rack ?? "Nog geen plek"} />
          <Glance label="Drinkvenster" value={`${wine.window.ready}–${wine.window.end}`} />
          <Glance label="Gem. per fles" value={euro(wine.price)} />
        </dl>

        {/* the actions of today's page, where they are today: directly under the facts */}
        <div
          ref={actions}
          role="group"
          aria-label="Acties"
          className="mx-gutter mt-4 flex flex-wrap items-center gap-2"
        >
          {/* on the narrowest phones the first action takes its own row and the other two share the next */}
          <Button
            disabled={wine.bottles === 0}
            onClick={open}
            className="flex-1 basis-full @min-[21.5rem]/frame:basis-0"
          >
            {wine.bottles === 0 ? "Geen flessen meer" : "Fles openen"}
          </Button>
          <Link
            href="/design/prototypes/racks"
            className={buttonStyles({
              variant: "secondary",
              className: "flex-1 px-5 @min-[21.5rem]/frame:flex-none",
            })}
          >
            Verplaatsen
          </Link>
          <button
            type="button"
            aria-label="Bewerken"
            title="Bewerken"
            onClick={() =>
              toast.show("Bewerken blijft het bestaande scherm; niet nagebouwd in dit prototype.")
            }
            className={buttonStyles({ variant: "secondary", size: "icon", className: "shrink-0" })}
          >
            <DotsIcon size={20} />
          </button>
        </div>
      </header>

      <div ref={body} className="@4xl/frame:pt-8">
        {nav === "anchors" ? (
          <>
            <nav
              aria-label="Onderdelen van deze pagina"
              className="scrollbar-none sticky top-0 z-20 -mb-px mt-2 flex gap-1 overflow-x-auto border-b border-hairline bg-canvas/90 px-gutter py-2 backdrop-blur-xl @4xl/frame:mt-0 @4xl/frame:px-0"
            >
              {SECTIONS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  aria-current={at === s.key ? "true" : undefined}
                  onClick={() => jump(s.key)}
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-small transition-colors duration-quick",
                    at === s.key
                      ? "bg-accent font-medium text-accent-ink"
                      : "text-ink-2 hover:text-ink",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </nav>
            <div className="divide-y divide-hairline px-gutter @4xl/frame:px-0">
              {SECTIONS.map((s) => (
                <div key={s.key}>{parts[s.key]}</div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div
              role="tablist"
              aria-label="Onderdelen van deze pagina"
              className="sticky top-0 z-20 mt-2 grid grid-cols-3 border-b border-hairline bg-canvas/90 px-gutter backdrop-blur-xl @4xl/frame:mt-0 @4xl/frame:px-0"
            >
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  id={`tab-${t.key}`}
                  data-tab={t.key}
                  aria-selected={tab === t.key}
                  aria-controls={tab === t.key ? `panel-${t.key}` : undefined}
                  tabIndex={tab === t.key ? 0 : -1}
                  onClick={() => chooseTab(t.key)}
                  onKeyDown={tabKeys}
                  className={cn(
                    "relative h-12 text-small transition-colors duration-quick",
                    tab === t.key ? "font-semibold text-ink" : "text-ink-2 hover:text-ink",
                  )}
                >
                  {t.label}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-accent-fg transition-opacity duration-base",
                      tab === t.key ? "opacity-100" : "opacity-0",
                    )}
                  />
                </button>
              ))}
            </div>
            {TABS.filter((t) => t.key === tab).map((t) => (
              <div
                key={t.key}
                role="tabpanel"
                id={`panel-${t.key}`}
                aria-labelledby={`tab-${t.key}`}
                tabIndex={0}
                className="ds-panel-in min-h-[24rem] divide-y divide-hairline px-gutter outline-none @4xl/frame:px-0"
              >
                {t.sections.map((s) => (
                  <div key={s}>{parts[s]}</div>
                ))}
              </div>
            ))}
          </>
        )}

        {/* once the actions above have scrolled away, the first of them stays in reach above the tab bar */}
        {away && (
          <div className="ds-panel-in pointer-events-none sticky bottom-[calc(var(--nav-height)+0.5rem)] z-20 mt-6 flex justify-end px-gutter @4xl/frame:hidden">
            <Button
              disabled={wine.bottles === 0}
              onClick={open}
              className="pointer-events-auto shadow-floating"
              data-floating-action
            >
              {wine.bottles === 0 ? "Geen flessen meer" : "Fles openen"}
            </Button>
          </div>
        )}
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
              if (nav === "tabs") setTab("cellar");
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

function Part({
  id,
  title,
  lead,
  children,
}: {
  id: SectionKey;
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  return (
    <section id={`s-${id}`} aria-labelledby={`h-${id}`} className="scroll-mt-14 py-7">
      <h2 id={`h-${id}`} className="font-display text-headline leading-tight">
        {title}
      </h2>
      {lead && <p className="mt-1 text-body text-ink-2">{lead}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Glance({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col-reverse gap-1 text-center">
      <dt className="text-caption font-medium uppercase tracking-[0.12em] text-ink-2">{label}</dt>
      <dd className="truncate text-title font-medium text-ink tnum">{value}</dd>
    </div>
  );
}

function Serve({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col-reverse gap-0.5 px-2">
      <dt className="text-micro font-medium uppercase tracking-[0.12em] text-ink-2">{label}</dt>
      <dd className="truncate text-small font-medium tnum">{value}</dd>
    </div>
  );
}

/** Where a fact comes from, said under it in one quiet line. */
function Source({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-caption text-ink-2">{children}</p>;
}

/**
 * Stands in for the label photo that leans against the bottle on today's page. A typeset card, never an imitation
 * of a real label: the prototype has no photos.
 */
function LabelPrint({ wine }: { wine: ProtoWine }) {
  return (
    <span
      aria-hidden="true"
      className="absolute bottom-[4%] right-[-4%] w-[46%] rotate-[4deg] rounded-[5px] bg-[#f4eee2] p-[3px] shadow-raised ring-1 ring-black/5"
    >
      <span className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-1 rounded-[3px] border border-[#4a2b33]/25 bg-[#efe5d2] px-1 text-center text-[#4a2b33]">
        <span className="text-[0.4375rem] uppercase tracking-[0.14em]">Grand Vin</span>
        <span className="h-px w-8 bg-[#4a2b33]/50" />
        <span className="font-display text-[0.6875rem] leading-[1.05]">{wine.producer}</span>
        <span className="font-display text-[0.75rem] tnum">{wine.year}</span>
      </span>
    </span>
  );
}
