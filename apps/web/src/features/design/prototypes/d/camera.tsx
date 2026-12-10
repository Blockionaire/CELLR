"use client";

import type { ReactNode, SVGProps } from "react";
import { BottleGlyph, type BottleShape, type WineTint } from "@/ui/bottle-glyph";
import { cn } from "@/ui/cn";
import { NOW, type ProtoWine } from "../data";

/**
 * A SIMULATED camera for the scanner prototypes. No camera is opened, no picture is taken and nothing is read: the
 * "viewfinder" is a drawing (the CELLR bottle, close up, on a dim table), and what the "scan" finds was written in
 * advance. Every wine below is made up.
 */
export type CameraState = "idle" | "live" | "denied" | "frozen";

export interface Shot {
  wine: ProtoWine;
  /** What the drawn label says. */
  mark: string;
  shape: BottleShape;
  tint: WineTint;
  /** How the reading of this picture ends in the prototype. */
  outcome: "new" | "owned" | "check";
}

const base = {
  bottles: 1,
  place: null,
  rating: null,
  favourite: false,
  note: null,
  added: `december ${NOW}`,
} as const;

export const SHOTS: readonly Shot[] = [
  {
    mark: "MOULIN",
    shape: "burgundy",
    tint: "red",
    outcome: "new",
    wine: {
      ...base,
      id: "clos-du-moulin-2020",
      producer: "Domaine du Clos du Moulin",
      name: "Saint-Joseph Les Granits",
      year: 2020,
      type: "red",
      region: "Rhône",
      country: "Frankrijk",
      grapes: "Syrah",
      price: 28,
      phase: "ready",
      window: { start: 2022, ready: 2024, peak: 2027, fade: 2032, end: 2036 },
      pairs: ["Lamsvlees", "Gegrilde groenten", "Harde kaas"],
      taste: { body: 4, tannin: 3, acidity: 3, fruit: 4, oak: 2, sweetness: 1 },
    },
  },
  {
    mark: "MONTELUPO",
    shape: "bordeaux",
    tint: "red",
    outcome: "owned",
    wine: {
      ...base,
      id: "montelupo-2019",
      producer: "Castello di Montelupo",
      name: "Chianti Classico Riserva Vigna del Sorbo Antico",
      year: 2019,
      type: "red",
      region: "Toscane",
      country: "Italië",
      grapes: "Sangiovese",
      price: 27,
      phase: "ready",
      window: { start: 2022, ready: 2024, peak: 2027, fade: 2032, end: 2035 },
      pairs: ["Pasta met ragù"],
      taste: { body: 3, tannin: 4, acidity: 4, fruit: 4, oak: 2, sweetness: 1 },
    },
  },
  {
    mark: "STEINBERG",
    shape: "burgundy",
    tint: "white",
    outcome: "new",
    wine: {
      ...base,
      id: "steinberg-2023",
      producer: "Weingut Steinberg",
      name: "Grüner Veltliner Federspiel",
      year: 2023,
      type: "white",
      region: "Wachau",
      country: "Oostenrijk",
      grapes: "Grüner veltliner",
      price: 19,
      phase: "ready",
      window: { start: 2024, ready: 2024, peak: 2026, fade: 2029, end: 2031 },
      pairs: ["Asperges", "Schnitzel"],
      taste: { body: 2, tannin: 1, acidity: 4, fruit: 3, oak: 1, sweetness: 1 },
    },
  },
  {
    mark: "LA COMBE",
    shape: "champagne",
    tint: "sparkling",
    outcome: "check",
    wine: {
      ...base,
      id: "la-combe-nv",
      producer: "Maison La Combe",
      name: "Crémant Brut Nature",
      year: 2022,
      type: "sparkling",
      region: "Bourgogne",
      country: "Frankrijk",
      grapes: "Chardonnay, pinot noir",
      price: 17,
      phase: "ready",
      window: { start: 2023, ready: 2023, peak: 2025, fade: 2028, end: 2030 },
      pairs: ["Aperitief"],
      taste: { body: 2, tannin: 1, acidity: 4, fruit: 3, oak: 1, sweetness: 1 },
    },
  },
];

type Icon = SVGProps<SVGSVGElement> & { size?: number };
const icon = ({ size = 22, ...p }: Icon, d: ReactNode) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...p}
  >
    {d}
  </svg>
);
export const FlashIcon = (p: Icon) => icon(p, <path d="M13 2 5 13.5h6L10 22l9-12.5h-6.5L13 2Z" />);
export const GalleryIcon = (p: Icon) =>
  icon(
    p,
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m5 18 5-5 3.5 3.5L16 14l3.5 4" />
    </>,
  );
export const KeyboardIcon = (p: Icon) =>
  icon(
    p,
    <>
      <rect x="2.5" y="6.5" width="19" height="11" rx="2.5" />
      <path d="M6.5 10.5h.01M10 10.5h.01M13.5 10.5h.01M17 10.5h.01M8 14h8" />
    </>,
  );
export const StackIcon = (p: Icon) =>
  icon(
    p,
    <>
      <rect x="7" y="3.5" width="13" height="13" rx="2.5" />
      <path d="M4 8v9.5A2.5 2.5 0 0 0 6.5 20H16" />
    </>,
  );

const TABLE = "radial-gradient(90% 60% at 50% 38%, #6b5341 0%, #3a2b22 45%, #17100d 100%), #17100d";

/** What the drawn camera sees: the bottle close up on a dim table. Fills the box it is in. */
function Scene({ shot }: { shot: Shot }) {
  return (
    <>
      {/* the table's edge, far behind the bottle */}
      <span className="absolute inset-x-0 top-[62%] h-px bg-white/10" />
      <span className="absolute inset-x-0 bottom-0 top-[62%] bg-black/25" />
      <BottleGlyph
        shape={shot.shape}
        tint={shot.tint}
        mark={shot.mark}
        {...(shot.outcome === "check" ? {} : { year: String(shot.wine.year) })}
        className="absolute left-1/2 top-[-92%] h-[190%] w-auto -translate-x-1/2 drop-shadow-[0_30px_40px_rgb(0_0_0/0.6)]"
      />
      {/* a camera's own softness at the edges */}
      <span
        className="absolute inset-0"
        style={{
          background: "radial-gradient(75% 60% at 50% 42%, transparent 55%, rgb(0 0 0 / 0.55))",
        }}
      />
    </>
  );
}

/**
 * The picture that was "taken", small: what the person checks the reading against. In the app this is their own
 * photo; here it is the same drawing the viewfinder showed.
 */
export function Snapshot({
  shot,
  label,
  className,
}: {
  shot: Shot;
  /** Left out where the box around it already says what it is. */
  label?: string;
  className?: string;
}) {
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={cn("relative isolate block overflow-hidden", className)}
      style={{ background: TABLE }}
    >
      <Scene shot={shot} />
    </span>
  );
}

/**
 * The drawn viewfinder: fills whatever box it is given. `frozen` is the moment after the shutter: the picture stands
 * still and dims a little. The guide marks where the label goes; it is a hint, not a crop.
 */
export function Viewfinder({
  shot,
  state,
  reading = false,
  guide = true,
  className,
  children,
}: {
  shot: Shot;
  state: CameraState;
  /** The label is being read: one soft line of light passes over it (still under reduced motion). */
  reading?: boolean;
  guide?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const on = state === "live" || state === "frozen";
  return (
    <div
      className={cn("relative isolate overflow-hidden bg-[#120c0b] text-[#f7eedd]", className)}
      data-camera={state}
    >
      {on && (
        <div
          aria-hidden="true"
          className={cn(
            "absolute inset-0 transition-[filter,opacity] duration-slow",
            state === "frozen" && "brightness-[0.72]",
          )}
          style={{ background: TABLE }}
        >
          <Scene shot={shot} />
        </div>
      )}
      {on && guide && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[25%] h-[38%] w-[62%] -translate-x-1/2"
        >
          {(
            [
              "left-0 top-0 border-l-2 border-t-2 rounded-tl-[18px]",
              "right-0 top-0 border-r-2 border-t-2 rounded-tr-[18px]",
              "left-0 bottom-0 border-l-2 border-b-2 rounded-bl-[18px]",
              "right-0 bottom-0 border-r-2 border-b-2 rounded-br-[18px]",
            ] as const
          ).map((c) => (
            <span
              key={c}
              className={cn(
                "absolute size-7 border-[#e3c285]",
                c,
                state === "frozen" && !reading && "opacity-0",
              )}
            />
          ))}
          {reading && (
            <span className="ds-sweep absolute inset-x-2 top-1/2 h-px bg-[#e3c285] shadow-[0_0_12px_2px_rgb(227_194_133/0.7)]" />
          )}
        </div>
      )}
      <span
        data-prototype-chrome
        className="absolute left-1/2 top-[calc(env(safe-area-inset-top)+4.25rem)] -translate-x-1/2 whitespace-nowrap rounded-full bg-black/55 px-2.5 py-1 text-micro text-white/85"
      >
        Gesimuleerd camerabeeld · fictieve fles
      </span>
      {children}
    </div>
  );
}

/** The shutter: one large round button, low on the screen where a thumb is. */
export function Shutter({
  onClick,
  disabled,
  label,
}: {
  onClick: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="group grid size-[4.75rem] shrink-0 place-items-center rounded-full border-[3px] border-white/90 outline-offset-4 transition-transform duration-quick active:scale-95 disabled:opacity-40"
    >
      <span className="size-[3.75rem] rounded-full bg-[#f7eedd] transition-transform duration-quick group-active:scale-90" />
    </button>
  );
}

/** A round control on the camera picture. */
export function GlassButton({
  label,
  pressed,
  onClick,
  children,
  className,
}: {
  label: string;
  pressed?: boolean;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full backdrop-blur-md transition-colors duration-quick",
        pressed ? "bg-[#e3c285] text-[#2b0b14]" : "bg-black/45 text-white hover:bg-black/60",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** What the camera says when it is not showing a picture: off (as the app starts today) or not allowed. */
export function CameraNotice({ state, onStart }: { state: CameraState; onStart: () => void }) {
  if (state !== "idle" && state !== "denied") return null;
  return (
    <div className="absolute inset-x-8 top-[30%] flex flex-col items-center text-center">
      <p className="font-display text-headline leading-tight">
        {state === "idle" ? "De live camera staat uit." : "CELLR mag de camera niet gebruiken."}
      </p>
      <p className="mt-2 text-small text-white/75">
        {state === "idle"
          ? "Zet hem aan en richt op het etiket. De ontspanknop werkt hoe dan ook."
          : "Sta het toe in je instellingen, of maak de foto met de ontspanknop: die opent de camera van je telefoon."}
      </p>
      {state === "idle" && (
        <button
          type="button"
          onClick={onStart}
          className="mt-5 h-12 rounded-full bg-[#e3c285] px-6 text-body font-semibold text-[#2b0b14] transition-transform duration-quick active:scale-[0.97]"
        >
          Camera gebruiken
        </button>
      )}
    </div>
  );
}

export const PRIVACY =
  "Om het etiket te lezen sturen we je foto naar onze AI-partner (OpenAI). Er wordt niets anders gedeeld.";
