"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { WineType } from "@cellr/domain";
import { buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { EmptyState } from "@/ui/empty-state";
import {
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
  StarIcon,
} from "@/ui/icons";
import { Sheet } from "@/ui/sheet";
import {
  euro,
  NOW,
  PHASE_LABEL,
  totalBottles,
  totalValue,
  TYPE_LABEL,
  windowLine,
  type Phase,
  type ProtoWine,
} from "../data";
import { HeartButton, ProtoPicture, wineHref } from "../parts";
import { useProtoStore } from "../store";
import { PHASE_DOT, PhaseLine, ProtoPortrait, ViewSwitch, type CellarView } from "./bits";

/**
 * The cellar, two variants (Phase 1d).
 *
 *  A. the bottle cards the app has today (tall picture on the wine's own stage, count and heart on it, the name in
 *     the display face), kept, under a header that is two rows instead of five and with drinking readiness said
 *     under the picture, never on it;
 *  B. the shelf: three bottles to a row, standing free on a shelf, no boxes; a tap opens a quick look.
 *
 * Both keep the search field on the screen at all times, all four views one tap away, and the way to the insights
 * as one line instead of a card. The type, the readiness filter, the order and the view live in the address
 * (`?type=red&phase=peak&sort=vintage&view=list`), so a filtered cellar can be reloaded and returned to; what is
 * typed in the search field never goes into the address.
 */
type Sort = "drink" | "recent" | "vintage" | "name";
const SORTS: Record<Sort, { label: string; by: (a: ProtoWine, b: ProtoWine) => number }> = {
  drink: { label: "Eerst drinken", by: (a, b) => a.window.fade - b.window.fade },
  recent: { label: "Laatst toegevoegd", by: () => 0 },
  vintage: { label: "Jaargang", by: (a, b) => a.year - b.year },
  name: { label: "Naam", by: (a, b) => a.name.localeCompare(b.name, "nl") },
};
const TYPES: readonly WineType[] = ["red", "white", "rose", "sparkling", "dessert", "fortified"];
const PHASES: readonly Phase[] = ["peak", "ready", "young", "fading"];

const isType = (v: string | null): v is WineType => TYPES.includes(v as WineType);
const isPhase = (v: string | null): v is Phase => PHASES.includes(v as Phase);
const isSort = (v: string | null): v is Sort => v !== null && v in SORTS;

export function CellarPrototype1d({ variant }: { variant: "a" | "b" }) {
  const { wines, openBottles } = useProtoStore();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // what the address says; anything it does not understand is ignored, never an error
  const type = isType(params.get("type")) ? (params.get("type") as WineType) : null;
  const phase = isPhase(params.get("phase")) ? (params.get("phase") as Phase) : null;
  const sort: Sort = isSort(params.get("sort")) ? (params.get("sort") as Sort) : "drink";
  const view: CellarView = params.get("view") === "list" ? "list" : "grid";
  const hrefWith = (change: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(change)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    return `${pathname}${query ? `?${query}` : ""}`;
  };
  // a filter replaces the address (one step back still leaves the cellar); it never adds a step of history
  const set = (change: Record<string, string | null>) =>
    router.replace(hrefWith(change), { scroll: false });

  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(false);
  const [peek, setPeek] = useState<string | null>(null);

  const inCellar = useMemo(() => wines.filter((w) => w.bottles > 0), [wines]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inCellar
      .filter((w) => !type || w.type === type)
      .filter((w) => !phase || w.phase === phase)
      .filter(
        (w) =>
          !q ||
          [w.name, w.producer, w.region, w.grapes, String(w.year)].some((s) =>
            s.toLowerCase().includes(q),
          ),
      )
      .sort(SORTS[sort].by);
  }, [inCellar, type, phase, sort, query]);
  const narrowed = shown.length !== inCellar.length;
  const extra = (phase ? 1 : 0) + (sort !== "drink" ? 1 : 0);
  const peeked = peek ? (wines.find((w) => w.id === peek) ?? null) : null;

  return (
    <div className="px-gutter pb-6">
      <header className="pt-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h1 className="font-display text-headline leading-none @4xl/frame:text-display">
            Kelder
          </h1>
          <div className="flex items-center gap-2">
            <ViewSwitch
              current={view}
              hrefOf={(v) =>
                v === "3d"
                  ? null
                  : v === "racks"
                    ? "/design/prototypes/racks"
                    : hrefWith({ view: v === "list" ? "list" : null })
              }
            />
            <Link
              href="/design/prototypes/scan"
              aria-label="Wijn toevoegen"
              className={buttonStyles({ size: "icon", className: "shrink-0" })}
            >
              <PlusIcon size={20} />
            </Link>
          </div>
        </div>

        {/* search: on the screen, one tap from typing; the rest of the filters behind the button inside it */}
        <div className="relative mt-4">
          <SearchIcon
            size={18}
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-2"
          />
          <input
            type="search"
            aria-label="Zoek in je kelder"
            placeholder="Zoek in je kelder"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-12 w-full rounded-full bg-surface pl-11 pr-24 text-body text-ink shadow-raised ring-1 ring-hairline placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-search-cancel-button]:hidden"
          />
          <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 pr-1">
            {query && (
              <button
                type="button"
                aria-label="Zoekopdracht wissen"
                onClick={() => setQuery("")}
                className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-raised"
              >
                <CloseIcon size={16} />
              </button>
            )}
            <button
              type="button"
              aria-label={
                extra > 0 ? `Filters en volgorde, ${extra} actief` : "Filters en volgorde"
              }
              aria-haspopup="dialog"
              onClick={() => setFilters(true)}
              className="relative grid size-10 place-items-center rounded-full text-ink hover:bg-raised"
            >
              <SlidersIcon size={20} />
              {extra > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-accent text-[0.625rem] font-semibold text-accent-ink"
                >
                  {extra}
                </span>
              )}
            </button>
          </div>
        </div>

        <div
          role="group"
          aria-label="Type wijn"
          className="scrollbar-none relative -mx-gutter mt-3 flex gap-2 overflow-x-auto px-gutter"
        >
          <TypeChip selected={type === null} onClick={() => set({ type: null })}>
            Alle
          </TypeChip>
          {TYPES.map((t) => {
            const count = inCellar.filter((w) => w.type === t).length;
            return count === 0 ? null : (
              <TypeChip
                key={t}
                selected={type === t}
                dot={t}
                onClick={() => set({ type: type === t ? null : t })}
              >
                {TYPE_LABEL[t]} <span className="tnum opacity-70">{count}</span>
              </TypeChip>
            );
          })}
        </div>

        {/* one line: what you are looking at, and the way to the insights (a line, not a card) */}
        <div className="mt-3 flex items-center justify-between gap-3 text-small">
          <p aria-live="polite" className="min-w-0 truncate text-ink-2">
            {narrowed ? (
              <>
                <span className="font-medium text-ink tnum">{shown.length}</span> van{" "}
                <span className="tnum">{inCellar.length}</span> wijnen
              </>
            ) : (
              <>
                <span className="font-medium text-ink tnum">{totalBottles(inCellar)}</span> flessen
                · <span className="tnum">{inCellar.length}</span> wijnen ·{" "}
                <span className="tnum">{euro(totalValue(inCellar))}</span>
              </>
            )}
          </p>
          <Link
            href="/design/prototypes/insights"
            className="inline-flex shrink-0 items-center gap-1 font-medium text-accent-fg"
          >
            <BarsGlyph />
            Inzichten
            <ChevronRightIcon size={14} />
          </Link>
        </div>
        {(phase || sort !== "drink") && (
          <p className="mt-2 flex flex-wrap gap-2">
            {phase && (
              <ActiveFilter onClear={() => set({ phase: null })}>{PHASE_LABEL[phase]}</ActiveFilter>
            )}
            {sort !== "drink" && (
              <ActiveFilter onClear={() => set({ sort: null })}>{SORTS[sort].label}</ActiveFilter>
            )}
          </p>
        )}
      </header>

      {shown.length === 0 ? (
        <EmptyState
          illustration={false}
          title="Geen wijnen gevonden."
          body="Probeer minder filters of een ander woord."
          className="py-12"
        />
      ) : view === "list" ? (
        <ul className="-mx-2 mt-3 flex flex-col @4xl/frame:grid @4xl/frame:grid-cols-2 @4xl/frame:gap-x-8">
          {shown.map((wine) => (
            <li key={wine.id}>
              <ListRow wine={wine} />
            </li>
          ))}
        </ul>
      ) : variant === "a" ? (
        <ul className="mt-4 grid grid-cols-2 gap-x-3.5 gap-y-6 @2xl/frame:grid-cols-4 @4xl/frame:grid-cols-5 @4xl/frame:gap-x-5">
          {shown.map((wine) => (
            <li key={wine.id} className="relative">
              <CardA wine={wine} />
              <HeartButton wine={wine} className="absolute right-0.5 top-0.5" />
            </li>
          ))}
        </ul>
      ) : (
        <Shelves wines={shown} onPeek={setPeek} />
      )}

      <Sheet
        open={filters}
        onClose={() => setFilters(false)}
        title="Filters en volgorde"
        closeLabel="Sluiten"
      >
        <div className="flex flex-col gap-6 pb-2">
          <fieldset>
            <legend className="eyebrow">Drinkrijpheid</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {PHASES.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={phase === p}
                  onClick={() => set({ phase: phase === p ? null : p })}
                  className={cn(
                    "inline-flex h-10 items-center gap-2 rounded-full border px-4 text-small transition-colors duration-quick",
                    phase === p
                      ? "border-accent-fg bg-accent/10 font-medium text-accent-fg"
                      : "border-hairline text-ink",
                  )}
                >
                  <span aria-hidden="true" className={cn("size-2 rounded-full", PHASE_DOT[p])} />
                  {PHASE_LABEL[p]}
                  <span className="tnum text-ink-2">
                    {inCellar.filter((w) => w.phase === p).length}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="eyebrow">Volgorde</legend>
            <div role="radiogroup" aria-label="Volgorde" className="mt-2 flex flex-col">
              {(Object.keys(SORTS) as Sort[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={sort === key}
                  onClick={() => set({ sort: key === "drink" ? null : key })}
                  className="flex h-12 items-center justify-between border-b border-hairline text-left text-body last:border-0"
                >
                  {SORTS[key].label}
                  {sort === key && <CheckIcon size={18} className="text-accent-fg" />}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      </Sheet>

      {/* B: the quick look. The bottle, what matters tonight, and the two things people do from here. */}
      <Sheet
        open={peeked !== null}
        onClose={() => setPeek(null)}
        title={peeked ? peeked.name : ""}
        closeLabel="Sluiten"
        bare
      >
        {peeked && (
          <div className="px-5 pb-5 pt-2">
            <div className="flex items-end gap-4">
              <ProtoPortrait wine={peeked} className="h-44 w-24 shrink-0" />
              <div className="min-w-0 flex-1 pb-2">
                <p className="text-micro font-medium uppercase tracking-[0.14em] text-bronze">
                  {peeked.producer}
                </p>
                <h2 className="mt-1 font-display text-[1.625rem] leading-[1.08] text-balance">
                  {peeked.name}
                </h2>
                <p className="mt-1.5 text-small text-ink-2">
                  <span className="font-display text-title text-accent-fg tnum">{peeked.year}</span>{" "}
                  · {peeked.region}
                </p>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-3 border-y border-hairline py-3 text-center">
              <Fact label="Flessen" value={String(peeked.bottles)} />
              <Fact label="Waar" value={peeked.place ? peeked.place.rack : "Zonder plek"} />
              <Fact label="Venster" value={`${peeked.window.ready}–${peeked.window.end}`} />
            </dl>
            <p className="mt-3 flex items-center gap-2 text-small text-ink-2">
              <PhaseLine phase={peeked.phase} className="text-small" />
              <span className="sr-only">: </span>
              <span className="truncate">{windowLine(peeked)}</span>
            </p>
            <div className="mt-5 flex gap-2">
              <Link href={wineHref(peeked.id)} className={buttonStyles({ block: true })}>
                Bekijk wijn
              </Link>
              <button
                type="button"
                onClick={() => {
                  openBottles(peeked.id, 1);
                  setPeek(null);
                }}
                className={buttonStyles({ variant: "tonal", className: "shrink-0" })}
              >
                Fles openen
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col-reverse gap-0.5">
      <dt className="text-micro font-medium uppercase tracking-[0.12em] text-ink-2">{label}</dt>
      <dd className="truncate text-body font-medium tnum">{value}</dd>
    </div>
  );
}

const BarsGlyph = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
    <rect x="2" y="8" width="3" height="6" rx="1" />
    <rect x="6.5" y="4" width="3" height="10" rx="1" />
    <rect x="11" y="6" width="3" height="8" rx="1" />
  </svg>
);

function TypeChip({
  selected,
  dot,
  onClick,
  children,
}: {
  selected: boolean;
  dot?: WineType;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-small transition-colors duration-quick",
        selected
          ? "bg-accent font-medium text-accent-ink"
          : "bg-surface text-ink shadow-raised ring-1 ring-hairline",
      )}
    >
      {dot && (
        <span
          aria-hidden="true"
          className="size-2 rounded-full ring-1 ring-black/10"
          style={{ background: `var(--wine-${dot})` }}
        />
      )}
      {children}
    </button>
  );
}

function ActiveFilter({ onClear, children }: { onClear: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClear}
      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent/10 pl-3 pr-2 text-caption font-medium text-accent-fg"
    >
      {children}
      <CloseIcon size={14} />
      <span className="sr-only">wissen</span>
    </button>
  );
}

/** Where in its drinking life a wine is, as a hair-thin line: the best years marked, today a dot. */
function WindowHair({ wine, className }: { wine: ProtoWine; className?: string }) {
  const { start, peak, fade, end } = wine.window;
  const span = Math.max(1, end - start);
  const at = (year: number) => `${Math.min(100, Math.max(0, ((year - start) / span) * 100))}%`;
  return (
    <span
      aria-hidden="true"
      className={cn("relative block h-[3px] rounded-full bg-ink/10", className)}
    >
      <span
        className={cn("absolute inset-y-0 rounded-full opacity-70", PHASE_DOT.peak)}
        style={{ left: at(peak), right: `calc(100% - ${at(fade)})` }}
      />
      <span
        className={cn(
          "absolute top-1/2 size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-canvas",
          PHASE_DOT[wine.phase],
        )}
        style={{ left: at(NOW) }}
      />
    </span>
  );
}

/** A: today's card, kept. Readiness is words and a hair line under the picture; the picture carries count only. */
function CardA({ wine }: { wine: ProtoWine }) {
  return (
    <Link href={wineHref(wine.id)} className="group block">
      <span className="relative block">
        <ProtoPicture
          wine={wine}
          shared
          className="aspect-[4/5] w-full rounded-[20px] shadow-raised ring-1 ring-hairline transition-transform duration-base ease-cellr group-hover:-translate-y-0.5 group-active:scale-[0.98]"
          bottleClassName="h-[80%]"
        />
        <span className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5">
          <span
            aria-label={wine.bottles === 1 ? "1 fles" : `${wine.bottles} flessen`}
            className="grid h-6 min-w-6 place-items-center rounded-full bg-surface/90 px-2 text-caption font-medium text-ink tnum shadow-raised backdrop-blur"
          >
            ×{wine.bottles}
          </span>
          {wine.rating !== null && (
            <span
              aria-label={`Jouw score ${wine.rating.toLocaleString("nl-NL")}`}
              className="inline-flex h-6 items-center gap-1 rounded-full bg-surface/90 px-2 text-caption font-medium text-ink tnum shadow-raised backdrop-blur"
            >
              <StarIcon size={11} fill="currentColor" className="text-bronze" />
              {wine.rating.toLocaleString("nl-NL", { minimumFractionDigits: 1 })}
            </span>
          )}
        </span>
      </span>
      <span className="mt-3 block truncate text-micro font-medium uppercase tracking-[0.14em] text-bronze">
        {wine.producer}
      </span>
      <span className="mt-1 line-clamp-3 font-display text-title leading-[1.14] text-ink">
        {wine.name}
      </span>
      <span className="mt-1 block truncate text-small text-ink-2">
        <span className="tnum">{wine.year}</span> · {wine.region}
      </span>
      <WindowHair wine={wine} className="mt-2.5" />
      <PhaseLine phase={wine.phase} className="mt-2 flex" />
      <span className="mt-0.5 flex min-w-0 items-center gap-1 text-caption text-ink-2">
        <PinIcon size={12} className="shrink-0 text-bronze" />
        <span className="truncate">
          {wine.place ? `${wine.place.rack} · rij ${wine.place.row}` : "Nog geen plek"}
        </span>
      </span>
    </Link>
  );
}

function ListRow({ wine }: { wine: ProtoWine }) {
  return (
    <Link
      href={wineHref(wine.id)}
      className="flex items-center gap-3 rounded-tile px-2 py-2.5 transition-colors duration-quick hover:bg-raised active:bg-raised"
    >
      <ProtoPicture
        wine={wine}
        shared
        className="h-[4.5rem] w-[3.25rem] shrink-0 rounded-[12px] ring-1 ring-hairline"
        bottleClassName="h-[84%]"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-micro font-medium uppercase tracking-[0.14em] text-bronze">
          {wine.producer}
        </span>
        <span className="block truncate font-display text-title leading-tight">{wine.name}</span>
        <span className="mt-0.5 flex items-center gap-2.5 text-caption text-ink-2">
          <span className="tnum">{wine.year}</span>
          <PhaseLine phase={wine.phase} />
          <span className="truncate">{wine.place ? wine.place.rack : "Geen plek"}</span>
        </span>
      </span>
      <span
        className="shrink-0 text-small text-ink-2 tnum"
        aria-label={wine.bottles === 1 ? "1 fles" : `${wine.bottles} flessen`}
      >
        ×{wine.bottles}
      </span>
    </Link>
  );
}

/** A house's name without the word every house has in front of it: "Domaine de la Goudhoek" becomes "Goudhoek". */
const shortHouse = (producer: string) =>
  producer
    .replace(
      /^(ch[âa]teau|domaine|weingut|bodegas?|castello|champagne|wijngoed|tenuta|quinta|mas|viña|cantina)\s+/i,
      "",
    )
    .replace(/^(de la|de l[’']|des|du|del|di|do|de)\s*/i, "");

/** B: bottles standing free on shelves, three to a row. The shelf is one line of light and one of shadow. */
function Shelves({ wines, onPeek }: { wines: readonly ProtoWine[]; onPeek: (id: string) => void }) {
  const rows: ProtoWine[][] = [];
  for (let i = 0; i < wines.length; i += 3) rows.push(wines.slice(i, i + 3));
  return (
    <div className="mt-2 flex flex-col">
      {rows.map((row, i) => (
        <ul key={i} className="relative grid grid-cols-3 gap-x-2 pb-5 pt-3">
          {/* the shelf the three stand on */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-[-0.5rem] top-[calc(0.75rem+9.5rem)] h-3 rounded-[3px]"
            style={{
              background:
                "linear-gradient(180deg, light-dark(#fffaf1, #3a2c2f), light-dark(#e3d6c3, #241a1d))",
              boxShadow:
                "0 10px 14px -6px rgb(0 0 0 / 0.22), inset 0 1px 0 rgb(255 255 255 / 0.35)",
            }}
          />
          {row.map((wine) => (
            <li key={wine.id} className="min-w-0">
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => onPeek(wine.id)}
                className="group flex w-full flex-col items-center text-center"
              >
                <ProtoPortrait
                  wine={wine}
                  className="h-[9.5rem] w-full transition-transform duration-base ease-spring group-hover:-translate-y-1 group-active:-translate-y-1.5"
                />
                <span className="mt-5 block w-full truncate text-micro font-medium uppercase tracking-[0.12em] text-bronze">
                  {shortHouse(wine.producer)}
                </span>
                <span className="mt-0.5 line-clamp-2 w-full font-display text-[1.0625rem] leading-[1.12] text-ink">
                  {wine.name}
                </span>
                <span className="mt-1 inline-flex items-center gap-1.5 text-caption text-ink-2">
                  <span
                    aria-hidden="true"
                    className={cn("size-1.5 rounded-full", PHASE_DOT[wine.phase])}
                  />
                  <span className="sr-only">{PHASE_LABEL[wine.phase]}, </span>
                  <span className="tnum">{wine.year}</span>
                  <span className="tnum" aria-label={`${wine.bottles} flessen`}>
                    · ×{wine.bottles}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
