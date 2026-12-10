import type { ReactNode } from "react";
import { cn } from "../cn";

export interface BarRow {
  key: string;
  label: string;
  value: number;
  /** A dot of the wine's colour, a flag: decoration beside the label. */
  leading?: ReactNode;
}

interface BarListProps {
  /** The list's name: "Bottles per region". */
  label: string;
  rows: readonly BarRow[];
  /** How a value is written. */
  format?: (value: number) => string;
  /** The chosen row's key, when rows can be chosen. */
  selected?: string | null;
  /** With it, every row is a button that reports being chosen (again to let go). */
  onSelect?: (key: string | null) => void;
  className?: string;
}

/**
 * Design System 2.0 chart kit: ranked bars, for "which is most". Categories without an order (regions, wine types,
 * producers) are ONE series, so every bar has the same colour: length already says how much, and colouring bars by
 * size or by category would spend colour on what the chart shows anyway. The name and the number are text on every
 * row; nothing has to be hovered.
 *
 * Choosing a row dims the others (drill-down): the page above decides what a choice filters.
 *
 * No hooks and no "use client": without `onSelect` a Server Component draws it and no JavaScript is sent for it.
 * With `onSelect` the rows are buttons, so the parent that passes it is a Client Component.
 */
export function BarList({ label, rows, format, selected, onSelect, className }: BarListProps) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const write = format ?? ((v: number) => String(v));
  return (
    <ul aria-label={label} className={cn("flex flex-col", className)}>
      {rows.map((row) => {
        const chosen = selected === row.key;
        const dimmed = selected != null && !chosen;
        const body = (
          <>
            <span className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-small text-ink">
                {row.leading}
                <span className="truncate">{row.label}</span>
              </span>
              <span className="shrink-0 text-small font-medium text-ink tnum">
                {write(row.value)}
              </span>
            </span>
            <span className="mt-1.5 block h-1.5 w-full">
              {/* a real width, not a scale: the rounded end keeps its shape; square at the baseline */}
              <span
                className={cn(
                  "block h-full min-w-0.5 rounded-r-full transition-[width,background-color] duration-base ease-cellr",
                  dimmed ? "bg-chart-muted" : "bg-chart-1",
                )}
                style={{ width: `${(row.value / max) * 100}%` }}
              />
            </span>
          </>
        );
        return (
          <li key={row.key}>
            {onSelect ? (
              <button
                type="button"
                aria-pressed={chosen}
                onClick={() => onSelect(chosen ? null : row.key)}
                className={cn(
                  "-mx-2 block w-[calc(100%+1rem)] rounded-control px-2 py-2.5 text-left transition-colors duration-quick hover:bg-raised",
                  chosen && "bg-raised",
                )}
              >
                {body}
              </button>
            ) : (
              <div className="py-2.5">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
