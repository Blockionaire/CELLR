import type { ReactNode } from "react";
import { cardStyles } from "./card";
import { cn } from "./cn";
import { ArrowDownIcon, ArrowUpIcon } from "./icons";

export interface StatDelta {
  /** The change as it should be read, sign included: "+3", "−€ 120". */
  text: string;
  direction: "up" | "down" | "flat";
  /** Compared with what: "since last month". A change without a period says nothing. */
  period: string;
  /** Whether this direction is good news. Colours the change; leave out when it is neither. */
  good?: boolean;
}

interface StatTileProps {
  /** Sentence case, no colon: "Bottles". */
  label: string;
  /** The figure: a string, or a `<RollingNumber>` when it can change in view. */
  value: ReactNode;
  /** Small text after the figure: "bottles", "%". */
  unit?: string;
  /** One quiet line under it: "of 21 bottles with a price". */
  hint?: ReactNode;
  /** A real change against a named period. Never invented: leave it out when there is nothing to compare with. */
  delta?: StatDelta;
  /** A sparkline or a small ring beside the figure. */
  aside?: ReactNode;
  /** "lg" for the one figure a screen leads with. */
  size?: "md" | "lg";
  className?: string;
}

/**
 * Design System 2.0: one number that matters, with its name. The figure is set in the sans with proportional
 * digits (a serif or tabular digits make a large number look decorative or loose). Wrap it in a link or a button
 * with `cardStyles({ interactive: true })` when it leads somewhere.
 */
export function StatTile({
  label,
  value,
  unit,
  hint,
  delta,
  aside,
  size = "md",
  className,
}: StatTileProps) {
  return (
    <div className={cn(cardStyles({ padding: size === "lg" ? "lg" : "md" }), className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-small text-ink-2">{label}</p>
          {/* Not through cn(): `text-hero` is not a size tailwind-merge knows, and it would drop the colour for it. */}
          <p
            className={`figure mt-1 flex items-baseline gap-1.5 text-ink ${size === "lg" ? "text-hero" : "text-display"}`}
          >
            {value}
            {unit && <span className="text-small tracking-normal text-ink-2">{unit}</span>}
          </p>
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
      {delta && (
        <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-small text-ink-2">
          <span
            className={cn(
              "inline-flex items-center gap-0.5 font-medium",
              delta.good === true && "text-tone-success-ink",
              delta.good === false && "text-tone-danger-ink",
              delta.good === undefined && "text-ink",
            )}
          >
            {delta.direction === "up" && <ArrowUpIcon size={14} strokeWidth={2} />}
            {delta.direction === "down" && <ArrowDownIcon size={14} strokeWidth={2} />}
            {delta.text}
          </span>
          <span>{delta.period}</span>
        </p>
      )}
      {hint && <p className="mt-1 text-small text-ink-3">{hint}</p>}
    </div>
  );
}
