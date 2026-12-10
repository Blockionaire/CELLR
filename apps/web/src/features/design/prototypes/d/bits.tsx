"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { BottlePortrait } from "@/features/cellar/bottle-portrait";
import { cn } from "@/ui/cn";
import { GridIcon, ListIcon, type IconProps } from "@/ui/icons";
import { StatusPill } from "@/ui/status-pill";
import type { Phase, ProtoWine } from "../data";

/** Pieces the Phase 1d variants share. */

export const PHASE_DOT: Record<Phase, string> = {
  young: "bg-young",
  ready: "bg-ready",
  peak: "bg-peak",
  fading: "bg-fading",
};
export const PHASE_INK: Record<Phase, string> = {
  young: "text-young-ink",
  ready: "text-ready-ink",
  peak: "text-peak-ink",
  fading: "text-fading-ink",
};
export const PHASE_RING: Record<Phase, string> = {
  young: "var(--young)",
  ready: "var(--ready)",
  peak: "var(--peak)",
  fading: "var(--fading)",
};

/**
 * The four stages in the words production uses for them (messages: "Nog niet", "Opent zich", "Op zijn best",
 * "Binnenkort drinken"), so a prototype reads like the app. The phase 1c prototypes keep their own words (data.ts).
 */
export const PHASE_WORDS: Record<Phase, string> = {
  young: "Nog niet",
  ready: "Opent zich",
  peak: "Op zijn best",
  fading: "Binnenkort drinken",
};

/** A wine's place in its life, in one line, in the same words. */
export function windowWords(wine: ProtoWine): string {
  if (wine.phase === "young") return `Nog niet: op dronk vanaf ${wine.window.ready}`;
  if (wine.phase === "fading") return `Binnenkort drinken: voor ${wine.window.end}`;
  return wine.phase === "peak"
    ? `Op zijn best tot en met ${wine.window.fade}`
    : `Opent zich, op zijn best vanaf ${wine.window.peak}`;
}

/** Drinking readiness the way the cellar cards say it today: a dot and the words, never a label over the picture. */
export function PhaseLine({ phase, className }: { phase: Phase; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-caption font-medium",
        PHASE_INK[phase],
        className,
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", PHASE_DOT[phase])} />
      {PHASE_WORDS[phase]}
    </span>
  );
}

/** The same, as the pill the wine page carries under the name. */
export function PhaseWordsPill({ phase }: { phase: Phase }) {
  return <StatusPill tone={phase}>{PHASE_WORDS[phase]}</StatusPill>;
}

/** The bottle as the existing wine page shows it: in a pool of its own colour, no box (production's BottlePortrait). */
export function ProtoPortrait({ wine, className }: { wine: ProtoWine; className?: string }) {
  return (
    <BottlePortrait
      wine={{
        type: wine.type,
        producer: wine.producer,
        wineName: wine.name,
        year: wine.year,
        image: null,
      }}
      {...(className ? { className } : {})}
    />
  );
}

const RackIcon = (p: IconProps) => (
  <svg
    width={p.size ?? 20}
    height={p.size ?? 20}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinecap="round"
    aria-hidden="true"
  >
    <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" />
    <path d="M3.5 12h17M12 3.5v17" />
    <circle cx="7.75" cy="7.75" r="1.4" />
    <circle cx="16.25" cy="16.25" r="1.4" />
  </svg>
);
const CubeIcon = (p: IconProps) => (
  <svg
    width={p.size ?? 20}
    height={p.size ?? 20}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3 20 7.5v9L12 21l-8-4.5v-9L12 3Z" />
    <path d="M4 7.5 12 12l8-4.5M12 12v9" />
  </svg>
);

export type CellarView = "grid" | "list" | "racks" | "3d";

const VIEWS: ReadonlyArray<{
  key: CellarView;
  label: string;
  Icon: (p: IconProps) => ReactNode;
}> = [
  { key: "grid", label: "Raster", Icon: GridIcon },
  { key: "list", label: "Lijst", Icon: ListIcon },
  { key: "racks", label: "Rekken", Icon: RackIcon },
  { key: "3d", label: "3D", Icon: CubeIcon },
];

/**
 * The four ways to look at the cellar, always all four, as one compact row of icons with the chosen one named. The
 * 3D view is the existing Smart Cellar one: it is not rebuilt here, so its entry says so instead of leading anywhere.
 */
export function ViewSwitch({
  current,
  hrefOf,
  className,
}: {
  current: CellarView;
  hrefOf: (view: CellarView) => string | null;
  className?: string;
}) {
  return (
    <nav
      aria-label="Weergave"
      className={cn("flex items-center gap-1 rounded-full bg-raised p-1", className)}
    >
      {VIEWS.map(({ key, label, Icon }) => {
        const active = key === current;
        const href = hrefOf(key);
        const classes = cn(
          "inline-flex h-9 items-center justify-center gap-1.5 rounded-full text-small transition-colors duration-quick",
          // the name of the current view is written out where there is room for it (not on a phone)
          active
            ? "w-10 bg-surface font-medium text-ink shadow-raised @md/frame:w-auto @md/frame:px-3"
            : "w-10 text-ink-2 hover:text-ink",
        );
        const inner = (
          <>
            <Icon size={18} />
            <span className={active ? "sr-only @md/frame:not-sr-only" : "sr-only"}>{label}</span>
          </>
        );
        return href ? (
          <Link
            key={key}
            href={href}
            scroll={false}
            aria-current={active ? "page" : undefined}
            className={classes}
          >
            {inner}
          </Link>
        ) : (
          <span
            key={key}
            role="link"
            aria-disabled="true"
            title="De bestaande 3D-kelder blijft zoals hij is; niet nagebouwd in dit prototype"
            className={cn(classes, "opacity-55")}
          >
            {inner}
          </span>
        );
      })}
    </nav>
  );
}
