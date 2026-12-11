"use client";

import Link from "next/link";
import {
  useId,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { labelMark, shapeFor } from "@/features/cellar/wine-visuals";
import { BottleGlyph } from "@/ui/bottle-glyph";
import { buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { ChevronRightIcon, CloseIcon } from "@/ui/icons";
import { totalBottles, type Phase, type ProtoWine, type RackSlot } from "../data";
import { ProtoPicture, wineHref } from "../parts";
import { useProtoStore } from "../store";
import { PHASE_WORDS, PHASE_DOT, PHASE_RING, PhaseLine, ViewSwitch } from "./bits";
import { lieWords, placeWords, rackViews, type ProtoRack, type RackView } from "./rack-data";

/**
 * Wine racks, three directions (Phase 1d). The Phase 1c racks drew every bottle as a coloured dot; that read as a
 * seat map. Here a bottle is a bottle:
 *
 *  A. lying bottles: every bottle on its side on a shelf, label towards you (the true picture of a wall rack);
 *  B. capsules: every bottle seen from the front of the rack, the capsule in its glass (the true picture of a rack
 *     whose bottles lie neck-first);
 *  C. miniature: each place drawn as the furniture it is (oak rack, steel wall rack, wine fridge behind glass), and
 *     in it each bottle the way it really lies there.
 *
 * All three keep what the racks must do: exact places, row and column, empty places, how full a rack is, a bottle
 * you can select (pointer and keyboard), and drinking readiness as a small mark or a separate overlay. Nothing here
 * touches Smart Cellar, the Rack Builder, Shared Racks or the 3D engine.
 */
export type RackStyle = "a" | "b" | "c";
type Pose = "capsule" | "lying";

/** Materials of the drawn furniture. Colours of objects, like the bottle's glass: they follow the theme a little. */
const MATERIALS = {
  "--wood-hi": "light-dark(#dcbd94, #7a563e)",
  "--wood": "light-dark(#c8a377, #5d4030)",
  "--wood-lo": "light-dark(#a8835a, #3d2a1f)",
  "--recess": "light-dark(#3a2a21, #130d0b)",
  "--steel-hi": "light-dark(#c9cdd1, #9aa0a6)",
  "--steel": "light-dark(#9a9fa5, #62676d)",
  "--wall": "light-dark(#ebe2d3, #3a2f31)",
  "--lacquer": "light-dark(#262123, #0a0708)",
  "--lacquer-hi": "light-dark(#4a4245, #2c2528)",
} as CSSProperties;

type Selection = { rack: string; row: number; col: number } | null;

export function RacksPrototype({ style }: { style: RackStyle }) {
  const { wines } = useProtoStore();
  const views = useMemo(() => rackViews(wines), [wines]);
  const [selected, setSelected] = useState<Selection>(null);
  const [overlay, setOverlay] = useState(false);

  const places = views.reduce((n, v) => n + v.slots.length, 0);
  const filled = views.reduce((n, v) => n + v.filled, 0);
  const unplaced = wines.filter((w) => !w.place && w.bottles > 0);
  const view = selected ? views.find((v) => v.rack.name === selected.rack) : undefined;
  const slot = view?.slots.find((s) => s.row === selected?.row && s.col === selected?.col);
  const chosen = slot?.wine ?? null;

  const phases = useMemo(() => {
    const count: Record<Phase, number> = { young: 0, ready: 0, peak: 0, fading: 0 };
    for (const v of views) for (const s of v.slots) if (s.wine) count[s.wine.phase] += 1;
    return count;
  }, [views]);

  return (
    <div style={MATERIALS} className="pb-6">
      <header className="px-gutter pt-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h1 className="font-display text-headline leading-none">Wijnrekken</h1>
          <ViewSwitch
            current="racks"
            hrefOf={(v) =>
              v === "3d"
                ? null
                : v === "racks"
                  ? `/design/prototypes/racks?v=${style}`
                  : `/design/prototypes/cellar${v === "list" ? "?view=list" : ""}`
            }
          />
        </div>
        <p className="mt-2 text-small text-ink-2">
          <span className="font-medium text-ink tnum">{filled}</span> van{" "}
          <span className="tnum">{places}</span> plekken bezet
          {unplaced.length > 0 && (
            <>
              {" · "}
              <span className="tnum">{totalBottles(unplaced)}</span> flessen zonder plek
            </>
          )}
        </p>

        {style !== "c" && (
          <p className="mt-1 text-caption text-ink-2">
            {style === "a"
              ? "Elke fles liggend getekend, etiket naar je toe."
              : "Elke fles van voren gezien: het glas met de capsule erin. De letter is de eerste van het wijnhuis."}
          </p>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            type="button"
            role="switch"
            aria-checked={overlay}
            onClick={() => setOverlay((on) => !on)}
            className="group inline-flex h-9 items-center gap-2.5 rounded-full pr-2 text-small text-ink"
          >
            <span
              aria-hidden="true"
              className={cn(
                "relative h-6 w-10 rounded-full transition-colors duration-base",
                overlay ? "bg-accent" : "bg-ink/20",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 size-5 rounded-full bg-surface shadow-raised transition-[left] duration-base ease-cellr",
                  overlay ? "left-[1.125rem]" : "left-0.5",
                )}
              />
            </span>
            Drinkrijpheid tonen
          </button>
          {overlay && (
            <ul aria-label="Legenda drinkrijpheid" className="flex flex-wrap gap-x-3 gap-y-1">
              {(Object.keys(phases) as Phase[]).map((p) => (
                <li key={p} className="inline-flex items-center gap-1.5 text-caption text-ink-2">
                  <span aria-hidden="true" className={cn("size-2 rounded-full", PHASE_DOT[p])} />
                  {PHASE_WORDS[p]} <span className="tnum text-ink">{phases[p]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>

      <div className="@4xl/frame:grid @4xl/frame:grid-cols-[minmax(0,1fr)_20rem] @4xl/frame:items-start @4xl/frame:gap-8 @4xl/frame:px-gutter">
        <div className="mt-5 flex flex-col gap-8 @4xl/frame:grid @4xl/frame:grid-cols-2 @4xl/frame:gap-x-8">
          {views.map((v) => (
            <Rack
              key={v.rack.name}
              view={v}
              style={style}
              overlay={overlay}
              selected={selected}
              chosen={chosen}
              onSelect={setSelected}
            />
          ))}
          {unplaced.length > 0 && (
            <section aria-labelledby="unplaced" className="px-gutter @4xl/frame:px-0">
              <h2 id="unplaced" className="font-display text-title">
                Zonder plek
              </h2>
              <ul className="mt-2 divide-y divide-hairline">
                {unplaced.map((w) => (
                  <li key={w.id}>
                    <Link href={wineHref(w.id)} className="flex items-center gap-3 py-2.5">
                      <ProtoPicture
                        wine={w}
                        className="h-12 w-9 shrink-0 rounded-chip"
                        bottleClassName="h-[82%]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-body leading-tight">
                          {w.name}
                        </span>
                        <span className="block truncate text-caption text-ink-2">
                          {w.producer} · {w.year}
                        </span>
                      </span>
                      <span
                        className="shrink-0 text-small text-ink-2 tnum"
                        aria-label={`${w.bottles} flessen`}
                      >
                        ×{w.bottles}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* what is selected: beside the racks on a wide frame, floating above the tab bar on a phone */}
        <div
          aria-live="polite"
          className={cn(
            "pointer-events-none sticky bottom-[calc(var(--nav-height)+0.75rem)] z-20 mt-4 px-3 @4xl/frame:pointer-events-auto @4xl/frame:top-6 @4xl/frame:bottom-auto @4xl/frame:mt-5 @4xl/frame:px-0",
          )}
        >
          {selected && view ? (
            <Detail
              wine={chosen}
              rack={view.rack}
              row={selected.row}
              col={selected.col}
              onClose={() => setSelected(null)}
            />
          ) : (
            <p className="hidden rounded-card border border-dashed border-hairline p-5 text-small text-ink-2 @4xl/frame:block">
              Kies een fles of een lege plek om te zien wat er ligt.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function Detail({
  wine,
  rack,
  row,
  col,
  onClose,
}: {
  wine: ProtoWine | null;
  rack: ProtoRack;
  row: number;
  col: number;
  onClose: () => void;
}) {
  return (
    <div
      data-testid="rack-detail"
      className="ds-panel-in pointer-events-auto flex items-center gap-3 rounded-card bg-surface p-3 shadow-floating ring-1 ring-hairline"
    >
      {wine ? (
        <>
          <ProtoPicture
            wine={wine}
            className="h-[4.5rem] w-[3.25rem] shrink-0 rounded-[12px]"
            bottleClassName="h-[84%]"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-micro font-medium uppercase tracking-[0.12em] text-bronze">
              {wine.producer}
            </p>
            <p className="line-clamp-2 font-display text-[1.125rem] leading-[1.15]">{wine.name}</p>
            <p className="mt-0.5 text-caption text-ink-2">
              <span className="tnum">{wine.year}</span> · {rack.name}, {placeWords(wine, rack)}
            </p>
            <p className="mt-1 flex items-center gap-3">
              <PhaseLine phase={wine.phase} />
              <span className="text-caption text-ink-2 tnum">
                {wine.bottles === 1 ? "1 fles" : `${wine.bottles} flessen`}
              </span>
            </p>
          </div>
          <Link
            href={wineHref(wine.id)}
            aria-label={`Bekijk ${wine.name}`}
            className={buttonStyles({ variant: "tonal", size: "icon", className: "shrink-0" })}
          >
            <ChevronRightIcon size={20} />
          </Link>
        </>
      ) : (
        <div className="min-w-0 flex-1 py-1 pl-2">
          <p className="font-display text-title leading-tight">Lege plek</p>
          <p className="mt-0.5 text-caption text-ink-2">
            {rack.name} · rij {row}, plek {col}
          </p>
          <p className="mt-1 text-caption text-ink-2">
            Vrij. Bij het toevoegen van een fles kun je deze plek kiezen.
          </p>
        </div>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label="Selectie sluiten"
        className="grid size-9 shrink-0 place-items-center self-start rounded-full text-ink-2 hover:bg-raised hover:text-ink"
      >
        <CloseIcon size={18} />
      </button>
    </div>
  );
}

// ---- one rack ------------------------------------------------------------------------------------------------

function Rack({
  view,
  style,
  overlay,
  selected,
  chosen,
  onSelect,
}: {
  view: RackView;
  style: RackStyle;
  overlay: boolean;
  selected: Selection;
  chosen: ProtoWine | null;
  onSelect: (s: Selection) => void;
}) {
  const { rack, slots, filled } = view;
  const headingId = useId();
  // A and B draw every rack one way, so the two can be judged as a style; C draws each bottle as it really lies.
  const pose: Pose =
    style === "a" ? "lying" : style === "b" ? "capsule" : rack.lie === "x" ? "lying" : "capsule";
  const furniture = style === "c" ? rack.kind : style === "a" ? "shelves" : "lattice";

  const move = (e: KeyboardEvent<HTMLButtonElement>, s: RackSlot) => {
    const step: Record<string, [number, number]> = {
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
    };
    const d = step[e.key];
    if (!d) return;
    const row = s.row + d[0];
    const col = s.col + d[1];
    if (row < 1 || row > rack.rows || col < 1 || col > rack.cols) return;
    e.preventDefault();
    e.currentTarget
      .closest("[data-rack]")
      ?.querySelector<HTMLButtonElement>(`[data-slot="${row}-${col}"]`)
      ?.focus();
  };

  // the phone frame scrolls inside itself, so "nearest" moves only as far as the rack needs to clear the sheet
  const reveal = (el: HTMLElement) => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.closest("[data-rack]")?.scrollIntoView({
      behavior: calm ? "auto" : "smooth",
      block: "nearest",
      inline: "nearest",
    });
  };

  const cells = slots.map((s) => {
    const isSelected =
      selected?.rack === rack.name && selected.row === s.row && selected.col === s.col;
    const sameWine = chosen !== null && s.wine?.id === chosen.id;
    const dim = chosen !== null && !sameWine;
    return (
      <button
        key={`${s.row}-${s.col}`}
        type="button"
        data-slot={`${s.row}-${s.col}`}
        // one stop per rack for Tab; the arrow keys walk the places
        tabIndex={
          isSelected ||
          (!selected && s.row === 1 && s.col === 1) ||
          (selected?.rack !== rack.name && s.row === 1 && s.col === 1)
            ? 0
            : -1
        }
        aria-pressed={isSelected}
        aria-label={
          s.wine
            ? `Rij ${s.row}, plek ${s.col}: ${s.wine.name} ${s.wine.year}, ${PHASE_WORDS[s.wine.phase].toLowerCase()}`
            : `Rij ${s.row}, plek ${s.col}: leeg`
        }
        onClick={(e) => {
          onSelect(isSelected ? null : { rack: rack.name, row: s.row, col: s.col });
          if (!isSelected) reveal(e.currentTarget);
        }}
        onKeyDown={(e) => move(e, s)}
        className={cn(
          "group/slot relative grid place-items-center outline-none",
          pose === "capsule" ? "aspect-square" : "aspect-[2.5/1]",
        )}
      >
        <Place furniture={furniture} filled={s.wine !== null} />
        {s.wine && (
          <span
            className={cn(
              "relative grid h-full w-full place-items-center transition-opacity duration-base",
              dim && "opacity-40",
            )}
          >
            {pose === "capsule" ? <Capsule wine={s.wine} /> : <LyingBottle wine={s.wine} />}
          </span>
        )}
        {/* readiness is an overlay: nothing of it shows until the person asks for it */}
        {overlay && s.wine && (
          <span
            aria-hidden="true"
            data-stage={s.wine.phase}
            className={cn(
              "absolute size-2.5 rounded-full ring-1 ring-black/25",
              PHASE_DOT[s.wine.phase],
              pose === "capsule" ? "bottom-[7%] right-[7%]" : "right-[4%] top-[14%]",
            )}
          />
        )}
        {/*
          selection and focus: a white ring with a dark edge around the place. White, so it can never be taken for
          the gold, green or red ring of the readiness overlay, and the dark edge keeps it clear on wood, steel,
          lacquer and the pale wall alike.
        */}
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-[2px] rounded-[10px] border-2 border-transparent transition-colors duration-quick group-focus-visible/slot:border-focus",
            (isSelected || sameWine) &&
              "border-white shadow-[0_0_0_1.5px_rgb(0_0_0/0.65),inset_0_0_0_1px_rgb(0_0_0/0.35)]",
            pose === "capsule" && "rounded-full",
          )}
          style={
            overlay && s.wine && !isSelected && !sameWine
              ? { borderColor: PHASE_RING[s.wine.phase] }
              : undefined
          }
        />
      </button>
    );
  });

  // lying bottles need room to be bottles; a rack of more than four across is then wider than a phone and scrolls
  const wide = pose === "lying" && style === "a" && rack.cols > 4;

  const grid = (
    <div
      className="grid"
      style={{
        gridTemplateColumns: `repeat(${rack.cols}, minmax(${pose === "lying" ? (style === "a" ? "5.5rem" : "3.75rem") : "1.75rem"}, 1fr))`,
      }}
    >
      {cells}
    </div>
  );

  return (
    <section
      data-rack={rack.name}
      aria-labelledby={headingId}
      // a chosen place is never left under the floating sheet: its rack scrolls clear of it
      className={cn("scroll-mb-44 scroll-mt-4", pose === "lying" && "@4xl/frame:col-span-2")}
    >
      <div className="flex items-end justify-between gap-3 px-gutter @4xl/frame:px-0">
        <div className="min-w-0">
          <h2 id={headingId} className="font-display text-title leading-tight">
            {rack.name}
          </h2>
          <p className="text-caption text-ink-2">
            {/* only C draws each bottle the way it really lies, so only C says how it lies */}
            {style === "c" ? `${rack.what} · ${lieWords(rack)}` : rack.what}
          </p>
        </div>
        <p className="shrink-0 text-right text-caption text-ink-2">
          <span className="font-sans text-small font-medium text-ink tnum">{filled}</span> van{" "}
          <span className="tnum">{slots.length}</span> plekken
          <span
            aria-hidden="true"
            className="mt-1 block h-1 w-24 overflow-hidden rounded-full bg-ink/10"
          >
            <span
              className="block h-full rounded-full bg-accent-fg"
              style={{ width: `${(filled / slots.length) * 100}%` }}
            />
          </span>
        </p>
      </div>

      <div className="relative mt-3">
        <div className="scrollbar-none relative overflow-x-auto px-gutter @4xl/frame:px-0">
          <Furniture kind={furniture} rack={rack}>
            {grid}
          </Furniture>
        </div>
        {wide && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-canvas to-transparent @2xl/frame:hidden"
          />
        )}
      </div>
      {wide && (
        <p className="mt-1.5 px-gutter text-caption text-ink-2 @2xl/frame:hidden">
          {rack.cols} plekken breed: veeg opzij voor de rest.
        </p>
      )}
    </section>
  );
}

// ---- furniture -----------------------------------------------------------------------------------------------

type FurnitureKind = "shelves" | "lattice" | ProtoRack["kind"];

const GRAIN =
  "repeating-linear-gradient(92deg, rgb(0 0 0 / 0.045) 0 1px, transparent 1px 7px), linear-gradient(180deg, var(--wood-hi), var(--wood) 55%, var(--wood-lo))";

function Furniture({
  kind,
  rack,
  children,
}: {
  kind: FurnitureKind;
  rack: ProtoRack;
  children: ReactNode;
}) {
  if (kind === "shelves") {
    // A: plain shelves on uprights; every bottle rests on its shelf (drawn by each place)
    return (
      <div
        className="relative w-max min-w-full rounded-[10px] px-2 pb-1 pt-2 shadow-raised"
        style={{ background: "var(--wall)", boxShadow: "inset 0 0 0 1px var(--hairline)" }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-2 rounded-l-[10px]"
          style={{ background: GRAIN }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 right-0 w-2 rounded-r-[10px]"
          style={{ background: GRAIN }}
        />
        {children}
      </div>
    );
  }
  if (kind === "lattice") {
    // B: the front of a rack of square openings
    return (
      <div className="rounded-[14px] p-1.5 shadow-raised" style={{ background: GRAIN }}>
        {children}
      </div>
    );
  }
  if (kind === "rack") {
    // C, an oak rack: a top board, sides, openings, and feet on the floor
    return (
      <div className="pb-3">
        <div className="relative">
          <div
            className="relative z-10 -mx-1 h-2.5 rounded-[5px] shadow-raised"
            style={{ background: GRAIN }}
          />
          <div
            className="rounded-b-[8px] px-2 pb-2 pt-1.5 shadow-raised"
            style={{ background: GRAIN }}
          >
            {children}
          </div>
          <div aria-hidden="true" className="flex justify-between px-4">
            <span className="h-2 w-3 rounded-b-[3px]" style={{ background: "var(--wood-lo)" }} />
            <span className="h-2 w-3 rounded-b-[3px]" style={{ background: "var(--wood-lo)" }} />
          </div>
          <span
            aria-hidden="true"
            className="absolute inset-x-6 -bottom-1.5 h-2 rounded-[50%] bg-black/20 blur-[5px]"
          />
        </div>
      </div>
    );
  }
  if (kind === "wall") {
    // C, a steel wall rack: bottles lie on two thin rails per row, fixed to the wall
    return (
      <div
        className="relative w-max min-w-full rounded-[10px] px-3 py-2"
        style={{ background: "var(--wall)", boxShadow: "inset 0 0 0 1px var(--hairline)" }}
      >
        {children}
      </div>
    );
  }
  // C, a wine fridge: lacquer body, a lit inside behind a glass door, a handle, a plinth
  return (
    <div className="pb-2">
      <div
        className="relative rounded-[14px] p-2 pb-0 shadow-floating"
        style={{ background: "linear-gradient(180deg, var(--lacquer-hi), var(--lacquer) 18%)" }}
      >
        <div aria-hidden="true" className="flex h-4 items-center justify-between px-2">
          <span className="h-[3px] w-8 rounded-full bg-white/15" />
          <span className="size-1 rounded-full bg-[#f0c27a]" />
        </div>
        <div
          className="relative overflow-hidden rounded-[8px] px-2 py-1.5 pr-5"
          style={{
            background:
              rack.lighting === "warm"
                ? "radial-gradient(120% 90% at 50% 0%, rgb(255 196 120 / 0.34), rgb(255 196 120 / 0.06) 60%), #171112"
                : "#171112",
            boxShadow:
              "inset 0 0 0 1px rgb(255 255 255 / 0.08), inset 0 10px 24px rgb(0 0 0 / 0.5)",
          }}
        >
          {children}
          {/* the glass door: a slanted reflection, and the handle */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(115deg, transparent 0 38%, rgb(255 255 255 / 0.07) 38% 46%, transparent 46% 52%, rgb(255 255 255 / 0.04) 52% 55%, transparent 55%)",
            }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-[18%] right-1.5 w-1 rounded-full"
            style={{ background: "linear-gradient(90deg, var(--steel-hi), var(--steel))" }}
          />
        </div>
        <div aria-hidden="true" className="flex h-4 items-center justify-center gap-1">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="h-[3px] w-3 rounded-full bg-white/10" />
          ))}
        </div>
      </div>
      <span
        aria-hidden="true"
        className="mx-8 -mt-0.5 block h-2 rounded-[50%] bg-black/25 blur-[5px]"
      />
    </div>
  );
}

/** What a place itself is made of, behind the bottle: an opening in wood, a shelf, two rails, a fridge shelf. */
function Place({ furniture, filled }: { furniture: FurnitureKind; filled: boolean }) {
  if (furniture === "lattice" || furniture === "rack") {
    return (
      <span
        aria-hidden="true"
        className="absolute inset-[3px] rounded-[9px]"
        style={{
          background: "var(--recess)",
          boxShadow: "inset 0 3px 6px rgb(0 0 0 / 0.55), inset 0 -1px 0 rgb(255 255 255 / 0.08)",
        }}
      />
    );
  }
  if (furniture === "fridge") {
    return (
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-[2px] h-[2px]"
        style={{
          background: "linear-gradient(90deg, transparent, var(--steel) 12% 88%, transparent)",
        }}
      />
    );
  }
  const berth = !filled && (
    <span
      aria-hidden="true"
      className="absolute inset-x-[9%] bottom-[20%] top-[22%] rounded-full bg-ink/[0.045] shadow-[inset_0_1px_2px_rgb(0_0_0/0.08)]"
    />
  );
  if (furniture === "wall") {
    return (
      <>
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-[11%] h-[2px]"
          style={{ background: "linear-gradient(180deg, var(--steel-hi), var(--steel))" }}
        />
        {berth}
      </>
    );
  }
  // shelves: the plank the bottle lies on
  return (
    <>
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-[6px]"
        style={{ background: GRAIN }}
      />
      {berth}
    </>
  );
}

// ---- bottles -------------------------------------------------------------------------------------------------

/** A bottle seen from the front of a rack: the shoulder of the glass, and in it the capsule with the house's initial. */
function Capsule({ wine }: { wine: ProtoWine }) {
  const id = useId();
  const sparkling = wine.type === "sparkling";
  const r = sparkling ? 9 : 7.2;
  const initial = labelMark(wine.producer, wine.name).slice(0, 1);
  // A house's own foil: a little darker or lighter than the type's, so neighbours of one colour still differ.
  const house = [...wine.producer].reduce((n, c) => n + c.charCodeAt(0), 0) % 3;
  const lightFoil = wine.type !== "red" && wine.type !== "fortified";
  return (
    <svg
      viewBox="0 0 40 40"
      aria-hidden="true"
      className="relative w-[74%] drop-shadow-[0_2px_2px_rgb(0_0_0/0.45)]"
    >
      <defs>
        <radialGradient id={`${id}-g`} cx="0.36" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#fff" stopOpacity="0.34" />
          <stop offset="0.42" stopColor="#fff" stopOpacity="0.04" />
          <stop offset="1" stopColor="#000" stopOpacity="0.5" />
        </radialGradient>
        <radialGradient id={`${id}-f`} cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.3" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="19" fill={`var(--glass-${wine.type})`} />
      <circle cx="20" cy="20" r="19" fill={`url(#${id}-g)`} />
      <circle
        cx="20"
        cy="20"
        r="18.4"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.2"
        strokeWidth="0.8"
      />
      {/* the shoulder falling away into the dark of the opening, then the lip of the neck */}
      <circle cx="20" cy="20" r="13.5" fill="#000" opacity="0.16" />
      <circle
        cx="20"
        cy="20"
        r={r + 2.2}
        fill="none"
        stroke="#fff"
        strokeOpacity="0.16"
        strokeWidth="0.7"
      />
      <path
        d="M8.5 13.5a13.2 13.2 0 0 1 9-7.2"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.38"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <circle cx="20" cy="20.8" r={r + 1.2} fill="#000" opacity="0.32" />
      <circle cx="20" cy="20" r={r} fill={`var(--foil-${wine.type})`} />
      {house > 0 && (
        <circle
          cx="20"
          cy="20"
          r={r}
          fill={house === 1 ? "#000" : "#fff"}
          opacity={house === 1 ? 0.3 : 0.16}
        />
      )}
      <circle cx="20" cy="20" r={r} fill={`url(#${id}-f)`} />
      <circle
        cx="20"
        cy="20"
        r={r - 2.4}
        fill="none"
        stroke="#000"
        strokeOpacity="0.22"
        strokeWidth="0.6"
      />
      {sparkling ? (
        <path
          d="M20 13v14M13 20h14"
          stroke="#000"
          strokeOpacity="0.28"
          strokeWidth="0.9"
          strokeLinecap="round"
        />
      ) : (
        <text
          x="20"
          y="22.2"
          textAnchor="middle"
          fontFamily="Georgia, serif"
          fontSize="6.5"
          fontWeight="700"
          fill={lightFoil ? "#000" : "#fff"}
          fillOpacity={lightFoil ? 0.5 : 0.7}
        >
          {initial}
        </text>
      )}
    </svg>
  );
}

/** The CELLR bottle on its side, neck to the left, label towards you. */
function LyingBottle({ wine }: { wine: ProtoWine }) {
  return (
    <span aria-hidden="true" className="@container relative block h-full w-full">
      <BottleGlyph
        shape={shapeFor(wine.type)}
        tint={wine.type}
        mark={labelMark(wine.producer, wine.name)}
        className="absolute left-1/2 top-[50%] h-[94cqw] w-auto -translate-x-1/2 -translate-y-1/2 -rotate-90 drop-shadow-[0_1px_1px_rgb(0_0_0/0.3)]"
      />
    </span>
  );
}
