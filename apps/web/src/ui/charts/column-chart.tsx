"use client";

import { useRef, type KeyboardEvent } from "react";
import { cn } from "../cn";

export interface Column {
  key: string;
  /** Under the column, and in its spoken name: "2016". */
  label: string;
  value: number;
}

interface ColumnChartProps {
  /** The chart's name for assistive tech: "Bottles per vintage". */
  label: string;
  columns: readonly Column[];
  /** How a column is spoken: (column) → "2016: 4 bottles". */
  describe: (column: Column) => string;
  selected?: string | null;
  onSelect?: (key: string | null) => void;
  /** Plot height in px. */
  height?: number;
  className?: string;
}

/**
 * Design System 2.0 chart kit: columns over something with an order (vintages, months). One series, one colour.
 * Columns are at most 24 px wide, rounded at the data end and square on the baseline they grow from, with air
 * between them.
 *
 * Every column is a button with a spoken value. The row is one Tab stop: Arrow keys move along it, Home and End jump
 * to the ends, Enter or Space chooses (and lets go again). Choosing dims the others; the page decides what it
 * filters and writes the value out in the frame's readout. Labels under the axis are thinned when there is no room:
 * first, last and the chosen one always show.
 */
export function ColumnChart({
  label,
  columns,
  describe,
  selected,
  onSelect,
  height = 132,
  className,
}: ColumnChartProps) {
  const row = useRef<HTMLDivElement>(null);
  const max = Math.max(1, ...columns.map((c) => c.value));
  const every = Math.ceil(columns.length / 7);
  const stop = selected ?? columns[0]?.key;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...(row.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const to =
      e.key === "ArrowRight"
        ? Math.min(all.length - 1, at + 1)
        : e.key === "ArrowLeft"
          ? Math.max(0, at - 1)
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? all.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    all[to]?.focus();
  };
  return (
    <div className={className}>
      <div
        ref={row}
        role="group"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex items-stretch border-b border-chart-grid"
        style={{ height }}
      >
        {columns.map((c) => {
          const chosen = selected === c.key;
          const dimmed = selected != null && !chosen;
          return (
            <button
              key={c.key}
              type="button"
              tabIndex={c.key === stop ? 0 : -1}
              aria-label={describe(c)}
              aria-pressed={onSelect ? chosen : undefined}
              onClick={onSelect ? () => onSelect(chosen ? null : c.key) : undefined}
              className="group flex min-w-0 flex-1 items-end justify-center rounded-t-chip px-0.5 hover:bg-raised/60"
            >
              <span
                className={cn(
                  "block w-full max-w-6 rounded-t-[4px] transition-[height,background-color] duration-base ease-cellr",
                  dimmed ? "bg-chart-muted" : "bg-chart-1",
                  !chosen && "group-hover:brightness-110",
                )}
                // a real height, not a scale: a scaled bar would squash its rounded top
                style={{ height: `${c.value === 0 ? 0 : Math.max(2, (c.value / max) * 100)}%` }}
              />
            </button>
          );
        })}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex">
        {columns.map((c, i) => {
          const show =
            i === 0 ||
            i === columns.length - 1 ||
            selected === c.key ||
            // a thinned label right before the last one would run into it
            (i % every === 0 && columns.length - 1 - i >= every);
          // a thinned label next to the chosen one would touch it
          const crowded =
            selected != null &&
            selected !== c.key &&
            columns.findIndex((x) => x.key === selected) !== -1 &&
            Math.abs(columns.findIndex((x) => x.key === selected) - i) < Math.max(1, every) &&
            every > 1;
          return (
            <span
              key={c.key}
              className={cn(
                "min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-micro tnum",
                selected === c.key ? "font-medium text-ink" : "text-ink-3",
              )}
            >
              {show && !crowded ? c.label : ""}
            </span>
          );
        })}
      </div>
    </div>
  );
}
