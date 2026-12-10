"use client";

import { useState, type ReactNode } from "react";
import { Card } from "@/ui/card";
import { BarList } from "@/ui/charts/bar-list";
import { ChartFrame } from "@/ui/charts/chart-frame";
import { ColumnChart } from "@/ui/charts/column-chart";
import { LineChart } from "@/ui/charts/line-chart";
import { SegmentedBar } from "@/ui/charts/segmented-bar";
import { Sparkline } from "@/ui/charts/sparkline";
import { TasteRadar } from "@/ui/charts/taste-radar";
import { PageHeader } from "@/ui/page-header";
import { RollingNumber } from "@/ui/rolling-number";
import { StatTile } from "@/ui/stat-tile";
import {
  euro,
  PHASE_FILL,
  PHASE_LABEL,
  totalBottles,
  totalValue,
  VALUE_HISTORY,
  type Phase,
  type ProtoWine,
} from "./data";
import { PhasePill, WineRow } from "./parts";
import { useProtoStore } from "./store";

/**
 * Prototype of Insights (Redesign 2.0, phase 1c; fictional data). One number leads, tiles appear only when they have
 * something to say, and every chart can be touched: a choice shows the wines behind it, right under the chart.
 */
const PHASES: readonly Phase[] = ["young", "ready", "peak", "fading"];
const share = (part: number) => `${Math.round(part * 100)}%`;
const bottlesOf = (n: number) => (n === 1 ? "1 fles" : `${n} flessen`);

export function InsightsPrototype() {
  const { wines } = useProtoStore();
  const cellar = wines.filter((w) => w.bottles > 0);
  const [phase, setPhase] = useState<string | null>(null);
  const [region, setRegion] = useState<string | null>(null);
  const [vintage, setVintage] = useState<string | null>(null);
  const [month, setMonth] = useState(VALUE_HISTORY.length - 1);

  const bottles = totalBottles(cellar);
  const value = totalValue(cellar);
  const history = [...VALUE_HISTORY.slice(0, -1), { ...VALUE_HISTORY.at(-1)!, value }];
  const before = history.at(-2)!.value;

  const phases = PHASES.map((key) => ({
    key,
    label: PHASE_LABEL[key],
    value: totalBottles(cellar.filter((w) => w.phase === key)),
    fill: PHASE_FILL[key],
  })).filter((p) => p.value > 0);

  const regions = [...new Set(cellar.map((w) => w.region))]
    .map((name) => ({
      key: name,
      label: name,
      value: totalBottles(cellar.filter((w) => w.region === name)),
    }))
    .sort((a, b) => b.value - a.value);
  const topRegions = regions.slice(0, 5);
  const otherRegions = regions.slice(5);
  const regionRows = otherRegions.length
    ? [
        ...topRegions,
        {
          key: "other",
          label: `Overige streken (${otherRegions.length})`,
          value: otherRegions.reduce((n, r) => n + r.value, 0),
        },
      ]
    : topRegions;

  const years = [...new Set(cellar.map((w) => w.year))].sort((a, b) => a - b);
  const vintages = Array.from(
    { length: years.at(-1)! - years[0]! + 1 },
    (_, i) => years[0]! + i,
  ).map((y) => ({
    key: String(y),
    label: String(y),
    value: totalBottles(cellar.filter((w) => w.year === y)),
  }));

  const rated = cellar.filter((w) => w.rating !== null);
  const mean = (pick: (w: ProtoWine) => number) =>
    Math.round((rated.reduce((n, w) => n + pick(w), 0) / Math.max(1, rated.length)) * 10) / 10;
  const taste = [
    { key: "body", label: "Body", value: mean((w) => w.taste.body) },
    { key: "tannin", label: "Tannine", value: mean((w) => w.taste.tannin) },
    { key: "acidity", label: "Zuren", value: mean((w) => w.taste.acidity) },
    { key: "fruit", label: "Fruit", value: mean((w) => w.taste.fruit) },
    { key: "oak", label: "Hout", value: mean((w) => w.taste.oak) },
    { key: "sweetness", label: "Zoet", value: mean((w) => w.taste.sweetness) },
  ];

  const phaseRow = phases.find((p) => p.key === phase);
  const regionRow = regionRows.find((r) => r.key === region);
  const vintageRow = vintages.find((v) => v.key === vintage);
  const inRegion = (w: ProtoWine) =>
    region === "other" ? otherRegions.some((r) => r.key === w.region) : w.region === region;

  return (
    <div className="px-gutter">
      <PageHeader compact title="Inzichten" subtitle="Berekend uit wat je zelf bijhoudt." />

      <StatTile
        size="lg"
        label="Geschatte waarde"
        value={<RollingNumber value={value} format={euro} />}
        delta={{
          text: euro(Math.abs(value - before)),
          direction: value > before ? "up" : value < before ? "down" : "flat",
          period: "sinds november",
        }}
        hint="Uit de prijzen die je zelf invoerde"
        aside={<Sparkline values={history.map((p) => p.value)} width={96} height={40} />}
      />
      <div className="mt-3 grid grid-cols-2 gap-3">
        <StatTile
          className="p-card-sm"
          label="Flessen"
          value={<RollingNumber value={bottles} locale="nl" />}
          hint={`${cellar.length} wijnen, ${regions.length} streken`}
        />
        <StatTile
          className="p-card-sm"
          label="Nu op dronk"
          value={
            <RollingNumber
              value={totalBottles(cellar.filter((w) => w.phase === "ready" || w.phase === "peak"))}
              locale="nl"
            />
          }
          hint={`van de ${bottles} flessen`}
        />
      </div>

      <div className="mt-section flex flex-col gap-4">
        <Card>
          <ChartFrame
            as="h2"
            title="Wanneer drinken"
            description="Aandeel van je flessen per drinkstadium"
            tableLabel="Tabel"
            readout={
              phaseRow
                ? `${phaseRow.label}: ${bottlesOf(phaseRow.value)}, ${share(phaseRow.value / bottles)}`
                : "Kies een stadium om de wijnen te zien."
            }
            table={{
              caption: "Flessen per drinkstadium",
              columns: ["Stadium", "Flessen", "Aandeel"],
              rows: phases.map((p) => [p.label, p.value, share(p.value / bottles)]),
            }}
          >
            <SegmentedBar
              label="Flessen per drinkstadium"
              segments={phases}
              formatShare={share}
              selected={phase}
              onSelect={setPhase}
            />
          </ChartFrame>
          <Drill
            title={phaseRow?.label}
            wines={phase ? cellar.filter((w) => w.phase === phase) : []}
            // every wine in this list is in the chosen stage: the heading says it once
            stage={false}
          />
        </Card>

        <Card>
          <ChartFrame
            as="h2"
            title="Waar je wijn vandaan komt"
            description="Flessen per streek"
            tableLabel="Tabel"
            readout={
              regionRow
                ? `${regionRow.label}: ${bottlesOf(regionRow.value)}`
                : `${regions.length} streken. Kies er een.`
            }
            table={{
              caption: "Flessen per streek",
              columns: ["Streek", "Flessen"],
              rows: regions.map((r) => [r.label, r.value]),
            }}
          >
            <BarList
              label="Flessen per streek"
              rows={regionRows}
              selected={region}
              onSelect={setRegion}
            />
          </ChartFrame>
          <Drill title={regionRow?.label} wines={region ? cellar.filter(inRegion) : []} />
        </Card>

        <Card>
          <ChartFrame
            as="h2"
            title="Jaargangen"
            description="Flessen per oogstjaar"
            tableLabel="Tabel"
            readout={
              vintageRow
                ? `${vintageRow.label}: ${vintageRow.value === 0 ? "geen flessen" : bottlesOf(vintageRow.value)}`
                : `Van ${years[0]} tot ${years.at(-1)}. Kies een jaar.`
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
          </ChartFrame>
          <Drill
            title={vintageRow?.label}
            wines={vintage ? cellar.filter((w) => String(w.year) === vintage) : []}
          />
        </Card>

        <Card>
          <ChartFrame
            as="h2"
            title="Geschatte waarde"
            description="Uit de prijzen die je zelf invoerde; geen marktwaarde"
            tableLabel="Tabel"
            readout={
              <>
                <span className="font-medium text-ink">{history[month]!.label}:</span>{" "}
                {euro(history[month]!.value)}
              </>
            }
            table={{
              caption: "Geschatte waarde per maand",
              columns: ["Maand", "Waarde"],
              rows: history.map((p) => [p.label, euro(p.value)]),
            }}
          >
            <LineChart
              label="Geschatte waarde per maand"
              points={history}
              format={euro}
              selected={month}
              onSelect={setMonth}
            />
          </ChartFrame>
        </Card>

        {rated.length >= 3 && (
          <Card>
            <ChartFrame
              as="h2"
              title="Jouw smaak"
              description={`Gemiddelde van de ${rated.length} wijnen die je beoordeelde, van 1 tot 5`}
              tableLabel="Tabel"
              table={{
                caption: "Jouw smaakprofiel",
                columns: ["Kenmerk", "Gemiddelde (1 tot 5)"],
                rows: taste.map((a) => [a.label, a.value.toLocaleString("nl-NL")]),
              }}
            >
              <TasteRadar
                label="Jouw smaakprofiel"
                axes={taste}
                describe={(a) => `${a.label} ${a.value.toLocaleString("nl-NL")} van 5`}
                size={232}
                className="mx-auto"
              />
            </ChartFrame>
          </Card>
        )}
      </div>
    </div>
  );
}

/** The wines behind a choice in a chart, right under it. */
function Drill({
  title,
  wines,
  stage = true,
}: {
  title: string | undefined;
  wines: readonly ProtoWine[];
  /** Whether each wine says its drinking stage. */
  stage?: boolean;
}): ReactNode {
  if (!title) return null;
  return (
    <div key={title} className="ds-panel-in mt-4 border-t border-hairline pt-3">
      <h3 className="eyebrow">{title}</h3>
      {wines.length === 0 ? (
        <p className="mt-2 text-small text-ink-2">Geen wijnen.</p>
      ) : (
        <ul className="-mx-2 mt-1">
          {wines.map((wine) => (
            <li key={wine.id}>
              <WineRow
                wine={wine}
                trailing={
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    {stage && <PhasePill phase={wine.phase} />}
                    <span className="text-caption text-ink-3 tnum">×{wine.bottles}</span>
                  </span>
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
