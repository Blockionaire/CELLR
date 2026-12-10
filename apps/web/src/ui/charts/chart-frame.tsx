"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "../cn";
import { ChevronDownIcon } from "../icons";

export interface ChartTableData {
  /** What the table lists: "Bottles per vintage". */
  caption: string;
  columns: readonly string[];
  rows: ReadonlyArray<ReadonlyArray<string | number>>;
}

interface ChartFrameProps {
  /** What the chart SHOWS ("Bottles per vintage"), not what to conclude from it. */
  title: string;
  /** A caveat or the unit, on the chart itself: "Bottles with a purchase price only". */
  description?: string;
  /**
   * The value being looked at, written out: "2016 · 4 bottles". Announced politely when it changes, so a keyboard
   * or screen-reader user gets what a sighted user reads off the chart.
   */
  readout?: ReactNode;
  children: ReactNode;
  /** Every chart has a table twin: the same numbers without colour, hover or eyesight. */
  table: ChartTableData;
  /** The toggle's words: "Show as table". */
  tableLabel: string;
  as?: "h2" | "h3";
  className?: string;
}

/**
 * Design System 2.0 chart kit: what every chart stands in. A real heading, a line that says the value in view, the
 * plot, and the same data as a table one tap away. A tooltip may add to this; it never is the only way to a value.
 */
export function ChartFrame({
  title,
  description,
  readout,
  children,
  table,
  tableLabel,
  as: Heading = "h3",
  className,
}: ChartFrameProps) {
  const id = useId();
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={cn("min-w-0", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Heading className="text-body font-medium text-ink">{title}</Heading>
          {description && <p className="mt-0.5 text-small text-ink-3">{description}</p>}
        </div>
        <button
          type="button"
          aria-expanded={asTable}
          aria-controls={id}
          onClick={() => setAsTable((v) => !v)}
          className="-mr-2 -mt-1.5 inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-caption text-ink-2 transition-colors duration-quick hover:bg-raised hover:text-ink"
        >
          {tableLabel}
          <ChevronDownIcon
            size={14}
            className={cn("transition-transform duration-quick", asTable && "rotate-180")}
          />
        </button>
      </div>
      <p aria-live="polite" className="mt-2 min-h-6 text-small text-ink-2">
        {readout}
      </p>
      <div className="mt-2">{children}</div>
      <div id={id} hidden={!asTable} className="mt-4">
        <table className="w-full text-left text-small">
          <caption className="sr-only">{table.caption}</caption>
          <thead>
            <tr className="border-b border-hairline text-ink-3">
              {table.columns.map((c, i) => (
                <th key={c} scope="col" className={cn("py-2 font-medium", i > 0 && "text-right")}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r} className="border-b border-hairline last:border-0">
                {row.map((cell, i) =>
                  i === 0 ? (
                    <th key={i} scope="row" className="py-2 font-normal text-ink">
                      {cell}
                    </th>
                  ) : (
                    <td key={i} className="py-2 text-right text-ink tnum">
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
