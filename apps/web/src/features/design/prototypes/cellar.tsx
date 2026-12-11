"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { WineType } from "@cellr/domain";
import { buttonStyles } from "@/ui/button";
import { Card } from "@/ui/card";
import { ChipGroup } from "@/ui/chip-group";
import { cn } from "@/ui/cn";
import { EmptyState } from "@/ui/empty-state";
import { Field } from "@/ui/field";
import {
  CellarIcon,
  CheckIcon,
  CloseIcon,
  GridIcon,
  ListIcon,
  SearchIcon,
  SlidersIcon,
} from "@/ui/icons";
import { Menu } from "@/ui/menu";
import { PageHeader } from "@/ui/page-header";
import { ProgressBar } from "@/ui/progress";
import { Segmented } from "@/ui/segmented";
import {
  PHASE_FILL,
  PHASE_LABEL,
  RACKS,
  slotsOf,
  totalBottles,
  TYPE_LABEL,
  type Phase,
  type ProtoWine,
} from "./data";
import { HeartButton, PhasePill, ProtoPicture, wineHref, WineRow } from "./parts";
import { useProtoStore } from "./store";

/**
 * Prototype of the cellar (Redesign 2.0, phase 1c; fictional data). The screen today spends five layers of controls
 * before the first bottle; here the header is one line, the filters one row, and two full rows of bottles stand
 * above the fold of a 390 × 844 phone. Racks are shown as what they are: places, filled or free.
 */
type View = "grid" | "list" | "racks";
type Sort = "drink" | "recent" | "vintage" | "name";

const SORTS: Record<Sort, { label: string; by: (a: ProtoWine, b: ProtoWine) => number }> = {
  drink: { label: "Eerst drinken", by: (a, b) => a.window.fade - b.window.fade },
  recent: { label: "Laatst toegevoegd", by: () => 0 },
  vintage: { label: "Jaargang", by: (a, b) => a.year - b.year },
  name: { label: "Naam", by: (a, b) => a.name.localeCompare(b.name, "nl") },
};

const TYPES: readonly WineType[] = ["red", "white", "rose", "sparkling", "dessert", "fortified"];

export function CellarPrototype() {
  const { wines } = useProtoStore();
  const [view, setView] = useState<View>("grid");
  const [types, setTypes] = useState<WineType[]>([]);
  const [sort, setSort] = useState<Sort>("drink");
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");

  const inCellar = useMemo(() => wines.filter((w) => w.bottles > 0), [wines]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inCellar
      .filter((w) => types.length === 0 || types.includes(w.type))
      .filter(
        (w) =>
          !q ||
          [w.name, w.producer, w.region, w.grapes, String(w.year)].some((s) =>
            s.toLowerCase().includes(q),
          ),
      )
      .sort(SORTS[sort].by);
  }, [inCellar, types, sort, query]);

  return (
    <div className="px-gutter">
      <PageHeader
        compact
        title="Wijnkelder"
        subtitle={`${totalBottles(inCellar)} flessen · ${inCellar.length} wijnen`}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={searching ? "Zoeken sluiten" : "Zoek in je kelder"}
              aria-expanded={searching}
              onClick={() => {
                setSearching((v) => !v);
                setQuery("");
              }}
              className={buttonStyles({ variant: "secondary", size: "icon" })}
            >
              {searching ? <CloseIcon /> : <SearchIcon />}
            </button>
            <Menu
              label={`Sorteren: ${SORTS[sort].label}`}
              triggerClassName={buttonStyles({ variant: "secondary", size: "icon" })}
              items={(Object.keys(SORTS) as Sort[]).map((key) => ({
                key,
                label: SORTS[key].label,
                // the chosen order carries the check; the others an empty place of the same width
                icon:
                  key === sort ? <CheckIcon size={18} /> : <span className="block size-[18px]" />,
                onSelect: () => setSort(key),
              }))}
            >
              <SlidersIcon />
            </Menu>
          </div>
        }
      />

      {searching && (
        <div className="ds-panel-in pb-3">
          <Field
            label="Zoek in je kelder"
            placeholder="Naam, producent, streek of jaar"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
        </div>
      )}

      <div className="flex items-center gap-3">
        <ChipGroup<WineType>
          className="min-w-0 flex-1"
          label="Type wijn"
          clearLabel="Alle types"
          value={types}
          onChange={setTypes}
          options={TYPES.map((type) => ({
            value: type,
            label: TYPE_LABEL[type],
            count: inCellar.filter((w) => w.type === type).length,
          })).filter((o) => o.count > 0)}
        />
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <p aria-live="polite" className="text-small text-ink-2">
          {shown.length === inCellar.length
            ? SORTS[sort].label
            : `${shown.length} van ${inCellar.length} wijnen`}
        </p>
        <Segmented
          label="Weergave"
          value={view}
          onChange={setView}
          options={[
            { value: "grid", label: "Raster", icon: <GridIcon size={18} /> },
            { value: "list", label: "Lijst", icon: <ListIcon size={18} /> },
            { value: "racks", label: "Rekken", icon: <CellarIcon size={18} /> },
          ]}
        />
      </div>

      {view === "racks" ? (
        <Racks wines={inCellar} />
      ) : shown.length === 0 ? (
        <EmptyState
          illustration={false}
          title="Geen wijnen gevonden."
          body="Probeer minder filters of een ander woord."
          className="py-12"
        />
      ) : view === "grid" ? (
        <ul key="grid" className="ds-panel-in mt-3 grid grid-cols-2 gap-x-3 gap-y-5">
          {shown.map((wine) => (
            <li key={wine.id} className="relative">
              <Link href={wineHref(wine.id)} className="group block">
                <span className="relative block">
                  <ProtoPicture
                    wine={wine}
                    shared
                    className="aspect-square w-full rounded-card transition-transform duration-quick ease-cellr group-active:scale-[0.97]"
                    bottleClassName="h-[84%]"
                  />
                  <span className="absolute bottom-2 left-2">
                    <PhasePill phase={wine.phase} />
                  </span>
                  {wine.bottles > 1 && (
                    <span
                      aria-label={`${wine.bottles} flessen`}
                      className="absolute bottom-2 right-2 grid h-6 min-w-6 place-items-center rounded-full bg-surface/90 px-1.5 text-caption font-medium text-ink tnum backdrop-blur"
                    >
                      ×{wine.bottles}
                    </span>
                  )}
                </span>
                <span className="eyebrow mt-2.5 block truncate">{wine.region}</span>
                <span className="mt-0.5 line-clamp-2 font-display text-title leading-[1.15]">
                  {wine.name}
                </span>
                <span className="mt-0.5 block truncate text-small text-ink-2">
                  {wine.producer} · {wine.year}
                </span>
              </Link>
              <HeartButton wine={wine} className="absolute right-0.5 top-0.5" />
            </li>
          ))}
        </ul>
      ) : (
        <ul key="list" className="ds-panel-in -mx-2 mt-2 flex flex-col">
          {shown.map((wine) => (
            <li key={wine.id}>
              <WineRow
                wine={wine}
                shared
                trailing={
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <PhasePill phase={wine.phase} />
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

/** Racks as places: how full each one is, and a floor plan where a filled place says which wine lies there. */
function Racks({ wines }: { wines: readonly ProtoWine[] }) {
  const [picked, setPicked] = useState<{ rack: string; wine: ProtoWine } | null>(null);
  const loose = wines.filter((w) => !w.place);
  return (
    <div key="racks" className="ds-panel-in mt-3 flex flex-col gap-3">
      {/* what the colours of the places mean, in words, once */}
      <ul aria-label="Kleur van een plek" className="flex flex-wrap gap-x-4 gap-y-1">
        {(Object.keys(PHASE_LABEL) as Phase[]).map((phase) => (
          <li key={phase} className="flex items-center gap-1.5 text-caption text-ink-2">
            <span aria-hidden="true" className={cn("size-2.5 rounded-full", PHASE_FILL[phase])} />
            {PHASE_LABEL[phase]}
          </li>
        ))}
      </ul>
      {RACKS.map((rack) => {
        const slots = slotsOf(rack, wines);
        const filled = slots.filter((s) => s.wine).length;
        const chosen = picked?.rack === rack.name ? picked.wine : null;
        return (
          <Card key={rack.name} padding="sm">
            <ProgressBar
              caption
              size="sm"
              label={rack.name}
              value={filled}
              max={slots.length}
              valueText={`${filled} van ${slots.length} plekken`}
            />
            <div
              role="group"
              aria-label={`Plattegrond van ${rack.name}`}
              className="mt-3 grid gap-1.5"
              style={{ gridTemplateColumns: `repeat(${rack.cols}, minmax(0, 1fr))` }}
            >
              {slots.map((slot) =>
                slot.wine ? (
                  <button
                    key={`${slot.row}-${slot.col}`}
                    type="button"
                    aria-pressed={chosen?.id === slot.wine.id}
                    aria-label={`Rij ${slot.row}, plek ${slot.col}: ${slot.wine.name}, ${PHASE_LABEL[slot.wine.phase]}`}
                    onClick={() =>
                      setPicked(
                        chosen?.id === slot.wine!.id ? null : { rack: rack.name, wine: slot.wine! },
                      )
                    }
                    className={cn(
                      "grid aspect-square place-items-center rounded-full transition-[transform,opacity] duration-quick ease-cellr active:scale-90",
                      chosen && chosen.id !== slot.wine.id && "opacity-35",
                    )}
                  >
                    <span
                      className={cn(
                        "block size-[72%] rounded-full ring-2 ring-surface",
                        PHASE_FILL[slot.wine.phase],
                        chosen?.id === slot.wine.id && "ring-ink",
                      )}
                    />
                  </button>
                ) : (
                  <span
                    key={`${slot.row}-${slot.col}`}
                    aria-hidden="true"
                    className="grid aspect-square place-items-center"
                  >
                    <span className="block size-[72%] rounded-full border border-dashed border-hairline" />
                  </span>
                ),
              )}
            </div>
            <div aria-live="polite" className="mt-2 min-h-[4.5rem]">
              {chosen ? (
                <div className="ds-panel-in -mx-2">
                  <WineRow wine={chosen} />
                </div>
              ) : (
                <p className="pt-2 text-small text-ink-3">
                  Tik op een gevulde plek om te zien welke wijn er ligt.
                </p>
              )}
            </div>
          </Card>
        );
      })}
      <ul aria-label="Betekenis van de kleuren" className="flex flex-wrap gap-2">
        {(["young", "ready", "peak", "fading"] as const).map((phase) => (
          <li key={phase}>
            <PhasePill phase={phase} />
          </li>
        ))}
      </ul>
      {loose.length > 0 && (
        <Card variant="ghost" padding="sm">
          <p className="text-small font-medium">Nog zonder plek</p>
          <div className="-mx-2 mt-1">
            {loose.map((wine) => (
              <WineRow key={wine.id} wine={wine} />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
