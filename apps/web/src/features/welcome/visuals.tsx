import type { ReactNode } from "react";
import { BottleGlyph, type BottleShape, type WineTint } from "@/ui/bottle-glyph";
import { cardStyles } from "@/ui/card";
import { cn } from "@/ui/cn";
import { StarIcon } from "@/ui/icons";
import { StatusPill } from "@/ui/status-pill";

/**
 * The drawings of the welcome page, in CELLR's own bottles, racks and colours. Server components without a script, a
 * photo or a request. Everything in them is invented, and every one is decoration: the words beside it say the same,
 * so assistive technology skips it (`aria-hidden` on the frame).
 */
const STAGE: Record<"red" | "white" | "rose" | "sparkling", string> = {
  red: "bg-stage-red",
  white: "bg-stage-white",
  rose: "bg-stage-rose",
  sparkling: "bg-stage-sparkling",
};
const SHAPE: Record<keyof typeof STAGE, BottleShape> = {
  red: "bordeaux",
  white: "burgundy",
  rose: "burgundy",
  sparkling: "champagne",
};
type Spot = keyof typeof STAGE | null;

/** An invented rack, shelf by shelf; the bottle looked for is the third on the second shelf. */
const RACK: readonly (readonly Spot[])[] = [
  ["red", "red", null, "white", "white"],
  ["red", "rose", "red", "white", null],
  ["sparkling", null, "red", "red", "sparkling"],
];
const FOUND = { row: 1, col: 2 };

/** The hero: a rack with one bottle pointed out, and below it which wine that is, where, and that it is ready. */
export function RackScene({
  title,
  wine,
  spot,
  ready,
}: {
  title: string;
  wine: string;
  spot: string;
  ready: string;
}) {
  return (
    <div aria-hidden="true" className="rounded-sheet bg-hero p-4 shadow-raised sm:p-8">
      <div className={cardStyles({ padding: "none", className: "mx-auto max-w-md p-4 sm:p-6" })}>
        <p className="font-display text-title">{title}</p>
        <div className="mt-4 flex flex-col gap-3">
          {RACK.map((shelf, row) => (
            <div key={row}>
              <div className="grid grid-cols-5 justify-items-center">
                {shelf.map((tint, col) => {
                  const found = row === FOUND.row && col === FOUND.col;
                  return (
                    <span
                      key={col}
                      className={cn(
                        "grid size-10 place-items-center rounded-full sm:size-14",
                        tint ? STAGE[tint] : "border border-dashed border-hairline",
                        found
                          ? "ring-[3px] ring-accent-fg ring-offset-2 ring-offset-surface"
                          : tint && "ring-1 ring-hairline",
                      )}
                    >
                      {tint && (
                        <BottleGlyph
                          shape={SHAPE[tint]}
                          tint={tint}
                          className="h-8 w-auto sm:h-11"
                        />
                      )}
                    </span>
                  );
                })}
              </div>
              <span className="mt-2 block h-[3px] rounded-full bg-hairline" />
            </div>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <p className="text-body font-medium">{wine}</p>
            <p className="text-small text-ink-2 tnum">{spot}</p>
          </div>
          <StatusPill tone="peak">{ready}</StatusPill>
        </div>
      </div>
    </div>
  );
}

/** The frame every small drawing stands in: one height, so the cards line up. */
function Frame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative flex h-44 items-center justify-center overflow-hidden rounded-tile bg-raised px-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

const CORNERS = [
  "left-0 top-0 rounded-tl-tile border-l-2 border-t-2",
  "right-0 top-0 rounded-tr-tile border-r-2 border-t-2",
  "bottom-0 left-0 rounded-bl-tile border-b-2 border-l-2",
  "bottom-0 right-0 rounded-br-tile border-b-2 border-r-2",
];

/** Scanning: a label in the viewfinder, and what was read from it. */
export function ScanVisual({ wine, read }: { wine: string; read: string }) {
  return (
    <Frame className="gap-4 bg-stage-red sm:gap-6">
      <span className="relative block h-36 w-24 shrink-0 overflow-hidden">
        {/* the bottle is larger than the viewfinder: what matters is its label */}
        <BottleGlyph
          mark="EXEMPLE"
          year="2019"
          className="absolute -top-[9rem] left-1/2 h-[19rem] w-auto max-w-none -translate-x-1/2"
        />
        {CORNERS.map((corner) => (
          <span key={corner} className={cn("absolute size-5 border-accent-fg", corner)} />
        ))}
      </span>
      <span className="min-w-0 rounded-tile bg-surface px-3 py-2 shadow-raised">
        <span className="block text-caption text-ink-2">{read}</span>
        <span className="block text-small font-medium text-ink">{wine}</span>
      </span>
    </Frame>
  );
}

const PLACES: readonly { key: "rack" | "fridge" | "shelf"; spots: readonly Spot[] }[] = [
  { key: "rack", spots: ["red", "red", "rose", null, "red", "white"] },
  { key: "fridge", spots: ["white", "sparkling", "sparkling", "white", null, null] },
  { key: "shelf", spots: ["red", null, "red", "red", "red", null] },
];
const DOT: Record<keyof typeof STAGE, string> = {
  red: "bg-[var(--wine-red)]",
  white: "bg-[var(--wine-white)]",
  rose: "bg-[var(--wine-rose)]",
  sparkling: "bg-[var(--wine-sparkling)]",
};

/** Places: three pieces of furniture, each with its bottles as dots. */
export function PlacesVisual({ names }: { names: Record<"rack" | "fridge" | "shelf", string> }) {
  return (
    <Frame className="px-3 sm:px-5">
      <span className="flex w-full max-w-xs flex-col gap-2">
        {PLACES.map((place) => (
          <span
            key={place.key}
            className="flex items-center justify-between gap-2 rounded-control bg-surface px-3 py-2.5"
          >
            <span className="truncate text-small text-ink">{names[place.key]}</span>
            <span className="flex shrink-0 gap-1 sm:gap-1.5">
              {place.spots.map((tint, i) => (
                <span
                  key={i}
                  className={cn(
                    "size-3 rounded-full",
                    tint ? DOT[tint] : "border border-ink-3 opacity-50",
                  )}
                />
              ))}
            </span>
          </span>
        ))}
      </span>
    </Frame>
  );
}

/** The drinking window: three stretches of a wine's life, each named, with this moment marked in the middle one. */
export function WindowVisual({ young, best, past }: { young: string; best: string; past: string }) {
  return (
    <Frame>
      <span className="flex w-full max-w-xs flex-col items-center gap-5">
        <StatusPill tone="peak" size="md">
          {best}
        </StatusPill>
        <span className="relative flex w-full gap-1">
          <span className="h-2 flex-[3] rounded-full bg-young opacity-50" />
          <span className="h-2 flex-[4] rounded-full bg-peak" />
          <span className="h-2 flex-[2] rounded-full bg-fading opacity-50" />
          <span className="absolute left-1/2 top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface shadow-floating ring-2 ring-ink" />
        </span>
        <span className="flex w-full justify-between gap-4 text-caption text-ink-2">
          <span>{young}</span>
          <span className="text-right">{past}</span>
        </span>
      </span>
    </Frame>
  );
}

/** A tasting: four stars out of five and a line of notes. */
export function TastingVisual({ note }: { note: string }) {
  return (
    <Frame>
      <span className="flex max-w-xs flex-col items-center gap-3 text-center">
        <span className="flex gap-1 text-accent-fg">
          {[1, 2, 3, 4, 5].map((star) => (
            <StarIcon key={star} size={28} fill={star <= 4 ? "currentColor" : "none"} />
          ))}
        </span>
        <span className="font-display text-title text-ink text-balance">{note}</span>
      </span>
    </Frame>
  );
}

const PEOPLE = ["A", "M", "S"];
const SHARED: readonly { shape: BottleShape; tint: WineTint }[] = [
  { shape: "burgundy", tint: "white" },
  { shape: "bordeaux", tint: "red" },
  { shape: "champagne", tint: "sparkling" },
];

/** A household: three people and the bottles they share. */
export function HouseholdVisual({ name }: { name: string }) {
  return (
    <Frame className="flex-col gap-3">
      <span className="flex items-end gap-3">
        {SHARED.map((bottle) => (
          <BottleGlyph key={bottle.shape} {...bottle} className="h-20 w-auto" />
        ))}
      </span>
      <span className="flex items-center gap-3">
        <span className="flex -space-x-2">
          {PEOPLE.map((initial) => (
            <span
              key={initial}
              className="grid size-9 place-items-center rounded-full bg-accent text-small font-medium text-accent-ink ring-2 ring-raised"
            >
              {initial}
            </span>
          ))}
        </span>
        <span className="text-small text-ink">{name}</span>
      </span>
    </Frame>
  );
}
