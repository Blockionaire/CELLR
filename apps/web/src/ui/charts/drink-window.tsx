"use client";

import { cn } from "../cn";

export interface WindowPhase {
  key: string;
  /** "Still young", "At its best". */
  label: string;
  /** First and last year of the phase, both included. */
  from: number;
  to: number;
  /** The fill, as a class: "bg-peak". The maturity colours keep their reserved meaning. */
  fill: string;
}

interface DrinkWindowProps {
  /** The control's name: "Drinking window, year by year". */
  label: string;
  phases: readonly WindowPhase[];
  /** This year: marked on the track. */
  now: number;
  /** The year being looked at. */
  year: number;
  onYearChange: (year: number) => void;
  /** The words under the now-marker: "now". */
  nowLabel: string;
  className?: string;
}

export const phaseOf = (phases: readonly WindowPhase[], year: number) =>
  phases.find((p) => year >= p.from && year <= p.to) ?? null;

/**
 * Design System 2.0 chart kit: a wine's drinking window you can walk through. The track is the wine's life, one
 * coloured part per phase; a marker shows this year; the handle is the year you are asking about, and the page says
 * in words what the wine is like then.
 *
 * The handle is a real range input (laid over the track, invisible): dragging, Arrow keys, Page Up and Down, Home
 * and End, and a spoken value ("2031: At its best") come from the browser. The years and phases are whatever the
 * page was given; this component invents nothing.
 */
export function DrinkWindow({
  label,
  phases,
  now,
  year,
  onYearChange,
  nowLabel,
  className,
}: DrinkWindowProps) {
  const from = Math.min(...phases.map((p) => p.from));
  const to = Math.max(...phases.map((p) => p.to));
  const span = Math.max(1, to - from);
  const at = (y: number) => `${(Math.min(span, Math.max(0, y - from)) / span) * 100}%`;
  const phase = phaseOf(phases, year);
  return (
    <div className={cn("select-none", className)}>
      <div className="relative h-11">
        <div className="absolute inset-x-0 top-1/2 flex h-2 -translate-y-1/2 gap-0.5">
          {phases.map((p) => (
            <span
              key={p.key}
              aria-hidden="true"
              className={cn(
                // Forced colours take every background away: an outline keeps each stretch a shape.
                "block h-full rounded-full transition-opacity duration-base forced-colors:border forced-colors:border-[CanvasText]",
                p.fill,
                phase && phase.key !== p.key && "opacity-40",
              )}
              style={{ flexGrow: p.to - p.from + 1, flexBasis: 0 }}
            />
          ))}
        </div>
        {/* Taller than the handle: 36 px against 28 visible (24 px plus its 2 px ring), so with the handle on this
            year about 4 px of the marker still show above and below it. */}
        {now >= from && now <= to && (
          <span
            aria-hidden="true"
            data-testid="drink-window-now"
            className="absolute top-1/2 h-9 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink forced-colors:bg-[CanvasText]"
            style={{ left: at(now) }}
          />
        )}
        <span
          aria-hidden="true"
          className="absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface shadow-floating ring-2 ring-ink transition-[left] duration-quick ease-cellr"
          style={{ left: at(year) }}
        />
        <input
          type="range"
          min={from}
          max={to}
          step={1}
          value={year}
          onChange={(e) => onYearChange(Number(e.target.value))}
          aria-label={label}
          aria-valuetext={phase ? `${year}: ${phase.label}` : String(year)}
          className="peer absolute inset-0 size-full cursor-pointer opacity-0"
        />
        {/* the focus ring of the invisible input, drawn around the track */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-1 inset-y-1 rounded-full peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus"
        />
      </div>
      <div aria-hidden="true" className="relative mt-1 h-4 text-micro text-ink-3 tnum">
        <span className="absolute left-0">{from}</span>
        <span className="absolute right-0">{to}</span>
        {now > from + span * 0.12 && now < to - span * 0.12 && (
          <span className="absolute -translate-x-1/2 text-ink-2" style={{ left: at(now) }}>
            {nowLabel}
          </span>
        )}
      </div>
    </div>
  );
}
