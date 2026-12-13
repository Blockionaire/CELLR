"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { WinePicture } from "@/features/cellar/wine-picture";
import { cn } from "@/ui/cn";
import { HeartIcon } from "@/ui/icons";
import { StatusPill } from "@/ui/status-pill";
import { PHASE_LABEL, type Phase, type ProtoWine } from "./data";
import { useProtoStore } from "./store";

/** Pieces the six prototypes share. */
export const wineHref = (id: string) => `/design/prototypes/wine?w=${id}`;

/** The existing CELLR wine picture (the drawn bottle on its tinted stage), fed a made-up wine. */
export function ProtoPicture({
  wine,
  shared = false,
  year = false,
  className,
  bottleClassName,
}: {
  wine: ProtoWine;
  /** Carry the bottle into the wine page (one per screen per wine). */
  shared?: boolean;
  year?: boolean;
  className?: string;
  bottleClassName?: string;
}) {
  return (
    <WinePicture
      wine={{
        vintageId: `proto-${wine.id}`,
        type: wine.type,
        producer: wine.producer,
        wineName: wine.name,
        year: wine.year,
        image: null,
      }}
      shared={shared}
      year={year}
      {...(className ? { className } : {})}
      {...(bottleClassName ? { bottleClassName } : {})}
    />
  );
}

export function PhasePill({ phase, size }: { phase: Phase; size?: "sm" | "md" }) {
  return (
    <StatusPill tone={phase} size={size}>
      {PHASE_LABEL[phase]}
    </StatusPill>
  );
}

export function HeartButton({ wine, className }: { wine: ProtoWine; className?: string }) {
  const { toggleFavourite } = useProtoStore();
  return (
    <button
      type="button"
      aria-pressed={wine.favourite}
      aria-label={`Favoriet: ${wine.name}`}
      onClick={() => toggleFavourite(wine.id)}
      className={cn(
        "grid size-11 place-items-center rounded-full transition-transform duration-quick ease-cellr active:scale-90",
        className,
      )}
    >
      <span
        className={cn(
          "grid size-9 place-items-center rounded-full bg-surface/90 shadow-raised backdrop-blur transition-colors duration-quick",
          wine.favourite ? "text-accent-fg" : "text-ink-2",
        )}
      >
        <HeartIcon size={18} {...(wine.favourite ? { fill: "currentColor" } : {})} />
      </span>
    </button>
  );
}

/** A wine as a row: the bottle, its name and what matters about it. The whole row leads to the wine. */
export function WineRow({
  wine,
  trailing,
  shared = false,
}: {
  wine: ProtoWine;
  trailing?: ReactNode;
  shared?: boolean;
}) {
  return (
    <Link
      href={wineHref(wine.id)}
      className="group flex items-center gap-3 rounded-tile px-2 py-2 transition-colors duration-quick hover:bg-raised active:bg-raised"
    >
      <ProtoPicture
        wine={wine}
        shared={shared}
        className="h-16 w-12 shrink-0 rounded-chip"
        bottleClassName="h-[82%]"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-title leading-tight">{wine.name}</span>
        <span className="block truncate text-small text-ink-2">
          {wine.producer} · {wine.year}
        </span>
      </span>
      {trailing ?? (
        <span
          className="shrink-0 text-small text-ink-3 tnum"
          aria-label={`${wine.bottles} flessen`}
        >
          ×{wine.bottles}
        </span>
      )}
    </Link>
  );
}
