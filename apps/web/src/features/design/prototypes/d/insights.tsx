"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import type { WineType } from "@cellr/domain";
import { BarList } from "@/ui/charts/bar-list";
import { ChartFrame } from "@/ui/charts/chart-frame";
import { ColumnChart } from "@/ui/charts/column-chart";
import { LineChart } from "@/ui/charts/line-chart";
import { TasteRadar } from "@/ui/charts/taste-radar";
import { cn } from "@/ui/cn";
import { ChevronRightIcon } from "@/ui/icons";
import { ProgressRing } from "@/ui/progress";
import {
  euro,
  NOW,
  totalBottles,
  totalValue,
  TYPE_LABEL,
  VALUE_HISTORY,
  type Phase,
  type ProtoWine,
} from "../data";
import { wineHref } from "../parts";
import { useProtoStore } from "../store";
import { PHASE_WORDS, PHASE_DOT, PhaseLine } from "./bits";
import { rackViews } from "./rack-data";

/**
 * Wine insights, raised (Phase 1d). Phase 1c was right in direction but said everything with horizontal bars. Here
 * each question gets the form that answers it, hand-built in SVG and HTML (no chart library):
 *
 *   what is my cellar made of     a ring of four parts, one tap from the cellar filtered on it
 *   when do I drink what          one line per wine across the years, today marked
 *   how full are my racks         a ring per rack against its capacity
 *   which years do I own          columns per vintage, with the wines of a year under it
 *   what do I like                a radar of the cellar's average structure
 *   where does it come from       countries, opening into regions
 *   what is it worth              a line you can walk along
 *   what did I open               months as columns; a month without records is drawn as unknown, never as zero
 *
 * Every chart has its table, its numbers are text (never in a series colour), and nothing here invents a figure:
 * the made-up cellar's own numbers are counted. FICTIONAL: the value per month and the opened bottles per month.
 * In the app a history is shown only when it was really recorded.
 */

/** Bottles opened per month; `null` is a month nothing was recorded for (not a month with nothing opened). */
const OPENED: ReadonlyArray<{ key: string; label: string; short: string; value: number | null }> = [
  { key: "jul", label: "Juli", short: "jul", value: 3 },
  { key: "aug", label: "Augustus", short: "aug", value: 2 },
  { key: "sep", label: "September", short: "sep", value: null },
  { key: "okt", label: "Oktober", short: "okt", value: 4 },
  { key: "nov", label: "November", short: "nov", value: 0 },
  { key: "dec", label: "December", short: "dec", value: 2 },
];

const bottlesOf = (n: number) => (n === 1 ? "1 fles" : `${n} flessen`);
const share = (part: number, whole: number) => `${Math.round((part / Math.max(1, whole)) * 100)}%`;

/** The parts of the ring. A fixed colour per part, whatever the cellar holds; the small types share the muted one. */
const PARTS = [
  {
    key: "red",
    label: "Rood",
    types: ["red"],
    color: "light-dark(var(--chart-1), var(--chart-2))",
  },
  {
    key: "white",
    label: "Wit",
    types: ["white"],
    color: "light-dark(var(--chart-2), var(--chart-1))",
  },
  { key: "sparkling", label: "Mousserend", types: ["sparkling"], color: "var(--chart-3)" },
  {
    key: "other",
    label: "Overig",
    types: ["rose", "orange", "dessert", "fortified"],
    color: "var(--chart-muted)",
  },
] as const satisfies ReadonlyArray<{
  key: string;
  label: string;
  types: readonly WineType[];
  color: string;
}>;

export function InsightsPrototype1d() {
  const { wines } = useProtoStore();
  const cellar = useMemo(() => wines.filter((w) => w.bottles > 0), [wines]);
  const bottles = totalBottles(cellar);

  const [part, setPart] = useState<string | null>(null);
  const [vintage, setVintage] = useState<string | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [month, setMonth] = useState(VALUE_HISTORY.length - 1);
  const [opened, setOpened] = useState(OPENED.length - 1);
  const [allWindows, setAllWindows] = useState(false);

  const parts = PARTS.map((p) => {
    const mine = cellar.filter((w) => (p.types as readonly WineType[]).includes(w.type));
    return { ...p, value: totalBottles(mine), wines: mine };
  }).filter((p) => p.value > 0);
  const chosenPart = parts.find((p) => p.key === part) ?? null;

  const years = [...new Set(cellar.map((w) => w.year))].sort((a, b) => a - b);
  const vintages = years.length
    ? Array.from({ length: years.at(-1)! - years[0]! + 1 }, (_, i) => {
        const year = years[0]! + i;
        return {
          key: String(year),
          label: String(year),
          value: totalBottles(cellar.filter((w) => w.year === year)),
        };
      })
    : [];
  const vintageWines = vintage ? cellar.filter((w) => String(w.year) === vintage) : [];

  const countries = [...new Set(cellar.map((w) => w.country))]
    .map((c) => ({ key: c, label: c, value: totalBottles(cellar.filter((w) => w.country === c)) }))
    .sort((a, b) => b.value - a.value);
  const regions = country
    ? [...new Set(cellar.filter((w) => w.country === country).map((w) => w.region))].map((r) => ({
        region: r,
        value: totalBottles(cellar.filter((w) => w.region === r)),
      }))
    : [];

  // the four scales a wine profile really has, under the names the app gives them today
  const axes = (["body", "tannin", "acidity", "sweetness"] as const).map((k, i) => ({
    key: k,
    label: ["Body", "Tannine", "Zuurgraad", "Zoetheid"][i]!,
    value:
      Math.round(
        (cellar.reduce((n, w) => n + w.taste[k] * w.bottles, 0) / Math.max(1, bottles)) * 10,
      ) / 10,
  }));

  const racks = rackViews(wines);
  const byUrgency = [...cellar].sort((a, b) => a.window.fade - b.window.fade);
  const windows = allWindows ? byUrgency : byUrgency.slice(0, 6);
  const from = Math.min(NOW - 1, ...cellar.map((w) => w.window.ready));
  const to = Math.max(NOW + 1, ...cellar.map((w) => w.window.end));
  const phaseCount = (p: Phase) => totalBottles(cellar.filter((w) => w.phase === p));

  return (
    <div className="px-gutter pb-8">
      <header className="pt-5">
        <Link
          href="/design/prototypes/cellar"
          className="inline-flex items-center gap-1 text-small text-ink-2"
        >
          <ChevronRightIcon size={14} className="rotate-180" />
          Kelder
        </Link>
        <h1 className="mt-1 font-display text-display leading-none">Inzichten</h1>
        <dl className="mt-4 flex items-baseline gap-x-6 border-b border-hairline pb-4">
          {(
            [
              ["flessen", String(bottles)],
              ["wijnen", String(cellar.length)],
              ["betaald", euro(totalValue(cellar))],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-caption text-ink-2">{label}</dt>
              <dd className="text-headline font-medium leading-none tnum">{value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <div className="@4xl/frame:grid @4xl/frame:grid-cols-2 @4xl/frame:gap-x-12">
        {/* when do I drink what */}
        <Block className="@4xl/frame:col-span-2">
          <ChartFrame
            as="h2"
            title="Wanneer drink je wat"
            description={`Per wijn: van op dronk tot het einde van het venster. De lijn is ${NOW}.`}
            tableLabel="Tabel"
            table={{
              caption: "Drinkvensters",
              columns: ["Wijn", "Op dronk", "Op zijn best", "Tot en met"],
              rows: byUrgency.map((w) => [
                `${w.name} ${w.year}`,
                w.window.ready,
                `${w.window.peak}–${w.window.fade}`,
                w.window.end,
              ]),
            }}
          >
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-ink-2">
              {(["fading", "peak", "ready", "young"] as const).map((p) => (
                <li key={p}>
                  <Link
                    href={`/design/prototypes/cellar?phase=${p}`}
                    className="inline-flex items-center gap-1.5 hover:text-ink"
                  >
                    <span aria-hidden="true" className={cn("size-2 rounded-full", PHASE_DOT[p])} />
                    {PHASE_WORDS[p]}{" "}
                    <span className="font-medium text-ink tnum">{phaseCount(p)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="relative mt-3">
              <ol className="flex flex-col">
                {windows.map((w) => (
                  <li key={w.id}>
                    <Link
                      href={wineHref(w.id)}
                      className="group block py-1.5 @4xl/frame:grid @4xl/frame:grid-cols-[20rem_minmax(0,1fr)] @4xl/frame:items-center @4xl/frame:gap-x-8"
                    >
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate text-small text-ink group-hover:underline">
                          {w.name} <span className="text-ink-2 tnum">{w.year}</span>
                        </span>
                        <PhaseLine phase={w.phase} className="shrink-0" />
                      </span>
                      <WindowLine wine={w} from={from} to={to} />
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
            <div className="mt-1 flex justify-between text-micro text-ink-2 tnum @4xl/frame:pl-[22rem]">
              <span>{from}</span>
              <span>{to}</span>
            </div>
            {byUrgency.length > 6 && (
              <button
                type="button"
                aria-expanded={allWindows}
                onClick={() => setAllWindows((v) => !v)}
                className="mt-2 text-small font-medium text-accent-fg"
              >
                {allWindows ? "Toon de zes dringendste" : `Toon alle ${byUrgency.length} wijnen`}
              </button>
            )}
          </ChartFrame>
        </Block>

        {/* what is my cellar made of */}
        <Block>
          <ChartFrame
            as="h2"
            title="Flessen per soort"
            description="Tik op een deel om het te lezen"
            tableLabel="Tabel"
            readout={
              chosenPart ? (
                <>
                  <span className="font-medium text-ink">{chosenPart.label}:</span>{" "}
                  {bottlesOf(chosenPart.value)}, {share(chosenPart.value, bottles)}
                </>
              ) : (
                <>
                  <span className="font-medium text-ink">Totaal:</span> {bottlesOf(bottles)}
                </>
              )
            }
            table={{
              caption: "Flessen per soort",
              columns: ["Soort", "Flessen", "Aandeel"],
              rows: parts.map((p) => [p.label, p.value, share(p.value, bottles)]),
            }}
          >
            <div className="flex items-center gap-5">
              <Ring parts={parts} total={bottles} chosen={part} onChoose={setPart} />
              <ul className="min-w-0 flex-1">
                {parts.map((p) => (
                  <li key={p.key}>
                    <button
                      type="button"
                      aria-pressed={part === p.key}
                      onClick={() => setPart(part === p.key ? null : p.key)}
                      className={cn(
                        "flex h-10 w-full items-center gap-2.5 rounded-chip px-2 text-left text-small transition-colors duration-quick",
                        part === p.key ? "bg-raised" : "hover:bg-raised/60",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-[3px]"
                        style={{ background: p.color }}
                      />
                      <span className="min-w-0 flex-1 truncate text-ink">{p.label}</span>
                      <span className="font-medium text-ink tnum">{p.value}</span>
                      <span className="w-9 text-right text-ink-2 tnum">
                        {share(p.value, bottles)}
                      </span>
                    </button>
                    {/* the small types share one colour in the ring, and are each named and counted here */}
                    {p.key === "other" && (
                      <ul className="mb-1 ml-7 border-l border-hairline pl-2.5">
                        {[...new Set(p.wines.map((w) => w.type))].map((t) => (
                          <li
                            key={t}
                            className="flex h-7 items-center gap-2.5 pr-2 text-caption text-ink-2"
                          >
                            <span className="min-w-0 flex-1 truncate">{TYPE_LABEL[t]}</span>
                            <span className="text-ink tnum">
                              {totalBottles(p.wines.filter((w) => w.type === t))}
                            </span>
                            <span className="w-9" />
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            {chosenPart && (
              <p className="ds-panel-in mt-3 flex items-center justify-between gap-3 border-t border-hairline pt-3 text-small">
                <span className="min-w-0 truncate text-ink-2">
                  {chosenPart.key === "other"
                    ? [...new Set(chosenPart.wines.map((w) => TYPE_LABEL[w.type]))].join(", ")
                    : chosenPart.wines.length === 1
                      ? "1 wijn"
                      : `${chosenPart.wines.length} wijnen`}
                </span>
                {chosenPart.key !== "other" && (
                  <Link
                    href={`/design/prototypes/cellar?type=${chosenPart.key}`}
                    className="inline-flex shrink-0 items-center gap-1 font-medium text-accent-fg"
                  >
                    Bekijk in je kelder
                    <ChevronRightIcon size={14} />
                  </Link>
                )}
              </p>
            )}
          </ChartFrame>
        </Block>

        {/* how full are my racks */}
        <Block>
          <ChartFrame
            as="h2"
            title="Bezetting van je rekken"
            description="Bezette plekken van het totaal per rek"
            tableLabel="Tabel"
            table={{
              caption: "Bezetting per rek",
              columns: ["Rek", "Bezet", "Plekken"],
              rows: racks.map((r) => [r.rack.name, r.filled, r.slots.length]),
            }}
          >
            <ul className="grid grid-cols-3 gap-2">
              {racks.map((r) => (
                <li key={r.rack.name}>
                  <Link
                    href="/design/prototypes/racks"
                    className="group flex flex-col items-center gap-2 text-center"
                  >
                    <ProgressRing
                      value={r.filled}
                      max={r.slots.length}
                      label={r.rack.name}
                      valueText={`${r.filled} van ${r.slots.length} plekken bezet`}
                      size={84}
                      thickness={7}
                    >
                      <span className="text-title font-medium leading-none tnum">{r.filled}</span>
                      <span className="mt-0.5 block text-micro text-ink-2 tnum">
                        van {r.slots.length}
                      </span>
                    </ProgressRing>
                    <span className="w-full truncate text-caption text-ink group-hover:underline">
                      {r.rack.name}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </ChartFrame>
        </Block>

        {/* which years do I own */}
        <Block>
          <ChartFrame
            as="h2"
            title="Flessen per jaargang"
            description="Tik op een jaar voor de wijnen"
            tableLabel="Tabel"
            readout={
              vintage ? (
                <>
                  <span className="font-medium text-ink">{vintage}:</span>{" "}
                  {bottlesOf(vintages.find((v) => v.key === vintage)?.value ?? 0)}
                </>
              ) : undefined
            }
            table={{
              caption: "Flessen per jaargang",
              columns: ["Jaargang", "Flessen"],
              rows: vintages.filter((v) => v.value > 0).map((v) => [v.label, v.value]),
            }}
          >
            <ColumnChart
              label="Flessen per jaargang"
              columns={vintages}
              describe={(c) => `${c.label}: ${c.value === 0 ? "geen flessen" : bottlesOf(c.value)}`}
              selected={vintage}
              onSelect={setVintage}
            />
            <Wines wines={vintageWines} />
          </ChartFrame>
        </Block>

        {/* what do I like */}
        <Block>
          <ChartFrame
            as="h2"
            title="De stijl van je kelder"
            description="Gemiddelde structuur van al je flessen, van 1 tot 5"
            tableLabel="Tabel"
            table={{
              caption: "Gemiddelde structuur",
              columns: ["Kenmerk", "Gemiddelde (1 tot 5)"],
              rows: axes.map((a) => [a.label, a.value.toLocaleString("nl-NL")]),
            }}
          >
            <TasteRadar
              label="Gemiddelde structuur van je kelder"
              axes={axes}
              describe={(a) => `${a.label} ${a.value.toLocaleString("nl-NL")} van 5`}
              size={224}
              className="mx-auto"
            />
          </ChartFrame>
        </Block>

        {/* where does it come from */}
        <Block>
          <ChartFrame
            as="h2"
            title="Flessen per land"
            description="Tik op een land voor de streken"
            tableLabel="Tabel"
            readout={
              country ? (
                <>
                  <span className="font-medium text-ink">{country}:</span>{" "}
                  {regions.map((r) => `${r.region} ${r.value}`).join(" · ")}
                </>
              ) : undefined
            }
            table={{
              caption: "Flessen per land",
              columns: ["Land", "Flessen"],
              rows: countries.map((c) => [c.label, c.value]),
            }}
          >
            <BarList
              label="Flessen per land"
              rows={countries}
              format={bottlesOf}
              selected={country}
              onSelect={setCountry}
            />
          </ChartFrame>
        </Block>

        {/* what is it worth */}
        <Block>
          <ChartFrame
            as="h2"
            title="Betaalde waarde per maand"
            description="Uit de prijzen die je zelf invoerde; geen marktwaarde"
            tableLabel="Tabel"
            readout={
              <>
                <span className="font-medium text-ink">{VALUE_HISTORY[month]!.label}:</span>{" "}
                {euro(VALUE_HISTORY[month]!.value)}
              </>
            }
            table={{
              caption: "Betaalde waarde per maand",
              columns: ["Maand", "Waarde"],
              rows: VALUE_HISTORY.map((p) => [p.label, euro(p.value)]),
            }}
          >
            <LineChart
              label="Betaalde waarde per maand"
              points={VALUE_HISTORY}
              format={euro}
              selected={month}
              onSelect={setMonth}
            />
          </ChartFrame>
        </Block>

        {/* what did I open */}
        <Block>
          <ChartFrame
            as="h2"
            title="Geopende flessen per maand"
            description="Een maand zonder gegevens is onbekend, niet nul"
            tableLabel="Tabel"
            readout={
              <>
                <span className="font-medium text-ink">{OPENED[opened]!.label}:</span>{" "}
                {OPENED[opened]!.value === null
                  ? "geen gegevens"
                  : OPENED[opened]!.value === 0
                    ? "geen fles geopend"
                    : `${bottlesOf(OPENED[opened]!.value!)} geopend`}
              </>
            }
            table={{
              caption: "Geopende flessen per maand",
              columns: ["Maand", "Geopend"],
              rows: OPENED.map((m) => [m.label, m.value ?? "geen gegevens"]),
            }}
          >
            <Months selected={opened} onSelect={setOpened} />
          </ChartFrame>
        </Block>
      </div>
    </div>
  );
}

function Block({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn("border-b border-hairline py-7 last:border-0", className)}>
      {children}
    </section>
  );
}

/** One wine's drinking years as a thin line: young, ready, best, past; a tick where today is. */
function WindowLine({ wine, from, to }: { wine: ProtoWine; from: number; to: number }) {
  const span = to - from;
  const at = (year: number) => ((Math.min(to, Math.max(from, year)) - from) / span) * 100;
  const { ready, peak, fade, end } = wine.window;
  const seg = (a: number, b: number, fill: string) =>
    b > a ? (
      <span
        className={cn("absolute inset-y-0 rounded-full", fill)}
        style={{ left: `${at(a)}%`, width: `calc(${at(b) - at(a)}% - 2px)` }}
      />
    ) : null;
  return (
    <span aria-hidden="true" className="relative mt-1.5 block h-1.5 rounded-full bg-ink/[0.07]">
      {seg(ready, peak, "bg-ready")}
      {seg(peak, fade + 1, "bg-peak")}
      {seg(fade + 1, end + 1, "bg-fading")}
      <span
        className="absolute -inset-y-1 w-0.5 rounded-full bg-ink"
        style={{ left: `${at(NOW + 0.5)}%` }}
      />
    </span>
  );
}

/** A ring of at most four parts. The parts are also buttons in the list beside it; the ring itself is the picture. */
function Ring({
  parts,
  total,
  chosen,
  onChoose,
}: {
  parts: ReadonlyArray<{ key: string; label: string; value: number; color: string }>;
  total: number;
  chosen: string | null;
  onChoose: (key: string | null) => void;
}) {
  const R = 40;
  const C = 2 * Math.PI * R;
  const GAP = 2.5;
  // where each arc starts: the lengths of the parts before it
  const arcs = parts.map((p, i) => ({
    ...p,
    length: (p.value / total) * C,
    before: parts.slice(0, i).reduce((sum, q) => sum + (q.value / total) * C, 0),
  }));
  const shown = parts.find((p) => p.key === chosen);
  return (
    <div className="relative size-[8.5rem] shrink-0">
      <svg viewBox="0 0 100 100" aria-hidden="true" className="size-full -rotate-90">
        {arcs.map((p) => (
          <circle
            key={p.key}
            cx="50"
            cy="50"
            r={R}
            fill="none"
            stroke={p.color}
            strokeWidth={chosen === p.key ? 15 : 11}
            strokeDasharray={`${Math.max(0.5, p.length - GAP)} ${C}`}
            strokeDashoffset={-p.before}
            opacity={chosen && chosen !== p.key ? 0.35 : 1}
            className="cursor-pointer transition-[stroke-width,opacity] duration-base"
            onClick={() => onChoose(chosen === p.key ? null : p.key)}
          />
        ))}
      </svg>
      <span className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <span>
          <span className="block text-headline font-medium leading-none tnum">
            {shown ? shown.value : total}
          </span>
          <span className="mt-1 block text-micro text-ink-2">
            {shown ? shown.label.toLowerCase() : "flessen"}
          </span>
        </span>
      </span>
    </div>
  );
}

/** Months as columns. A month with no record gets a dashed outline and a dash: unknown, never zero. */
function Months({ selected, onSelect }: { selected: number; onSelect: (i: number) => void }) {
  const top = Math.max(1, ...OPENED.map((m) => m.value ?? 0));
  return (
    <div role="group" aria-label="Geopende flessen per maand" className="flex h-36 items-end gap-2">
      {OPENED.map((m, i) => (
        <button
          key={m.key}
          type="button"
          aria-pressed={selected === i}
          aria-label={`${m.label}: ${m.value === null ? "geen gegevens" : bottlesOf(m.value)}`}
          onClick={() => onSelect(i)}
          className="group flex h-full flex-1 flex-col items-center justify-end gap-1"
        >
          <span className="text-caption font-medium text-ink tnum">{m.value ?? "–"}</span>
          {m.value === null ? (
            <span className="h-6 w-full max-w-10 rounded-t-[4px] border border-b-0 border-dashed border-ink/30" />
          ) : (
            <span
              className={cn(
                "w-full max-w-10 rounded-t-[4px] transition-opacity duration-quick",
                selected === i ? "opacity-100" : "opacity-55 group-hover:opacity-80",
              )}
              style={{
                height: `${Math.max(2, (m.value / top) * 68)}%`,
                background: "var(--chart-1)",
              }}
            />
          )}
          <span
            className={cn(
              "w-full border-t border-hairline pt-1 text-micro",
              selected === i ? "font-semibold text-ink" : "text-ink-2",
            )}
          >
            {m.short}
          </span>
        </button>
      ))}
    </div>
  );
}

/** The wines behind a choice in a chart, right under it. */
function Wines({ wines }: { wines: readonly ProtoWine[] }) {
  if (wines.length === 0) return null;
  return (
    <ul className="ds-panel-in mt-3 divide-y divide-hairline border-t border-hairline">
      {wines.map((w) => (
        <li key={w.id}>
          <Link href={wineHref(w.id)} className="flex items-baseline justify-between gap-3 py-2.5">
            <span className="min-w-0 truncate font-display text-body">{w.name}</span>
            <span className="shrink-0 text-caption text-ink-2 tnum">×{w.bottles}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
