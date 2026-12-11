import { cn } from "../cn";

export interface Segment {
  key: string;
  label: string;
  value: number;
  /** The fill, as a class: "bg-ready". Colours with a reserved meaning (a wine's maturity) keep it here. */
  fill: string;
}

interface SegmentedBarProps {
  /** What the whole is: "21 bottles by drinking window". */
  label: string;
  segments: readonly Segment[];
  format?: (value: number) => string;
  /** How a share is written: (0.38) → "38%". */
  formatShare: (share: number) => string;
  selected?: string | null;
  onSelect?: (key: string | null) => void;
  className?: string;
}

/**
 * Design System 2.0 chart kit: one whole split into parts (at most six), for "how is it divided". A thin bar with
 * a 2 px gap of the surface between parts (no outlines), and under it the legend that IS the data: name, amount and
 * share as text on every row. The legend rows are the buttons; the bar's parts answer a tap too.
 *
 * This replaces a donut where parts are compared: lengths on one line are easier to compare than arcs, and the
 * middle of a donut holds one number that the legend holds anyway.
 */
export function SegmentedBar({
  label,
  segments,
  format,
  formatShare,
  selected,
  onSelect,
  className,
}: SegmentedBarProps) {
  const total = segments.reduce((sum, s) => sum + s.value, 0) || 1;
  const write = format ?? ((v: number) => String(v));
  const shown = segments.filter((s) => s.value > 0);
  return (
    // a container: the legend takes two columns where the chart itself is wide enough, whatever the screen
    <div className={cn("@container", className)}>
      <div aria-hidden="true" className="flex h-8 items-center gap-0.5">
        {shown.map((s) => (
          <span
            key={s.key}
            onClick={onSelect ? () => onSelect(selected === s.key ? null : s.key) : undefined}
            className={cn(
              "block h-2 min-w-1 rounded-full transition-[opacity,height] duration-base ease-cellr",
              s.fill,
              onSelect && "cursor-pointer",
              selected != null && selected !== s.key && "opacity-30",
              selected === s.key && "h-3",
            )}
            style={{ flexGrow: s.value, flexBasis: 0 }}
          />
        ))}
      </div>
      <ul aria-label={label} className="mt-1 grid gap-x-4 @md:grid-cols-2">
        {segments.map((s) => {
          const chosen = selected === s.key;
          const row = (
            <>
              <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", s.fill)} />
              <span className="min-w-0 flex-1 truncate text-small text-ink">{s.label}</span>
              <span className="shrink-0 text-small text-ink tnum">
                <span className="font-medium">{write(s.value)}</span>
                <span className="ml-1.5 text-ink-3">{formatShare(s.value / total)}</span>
              </span>
            </>
          );
          return (
            <li key={s.key}>
              {onSelect ? (
                <button
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => onSelect(chosen ? null : s.key)}
                  className={cn(
                    "-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-control px-2 py-2 text-left transition-colors duration-quick hover:bg-raised",
                    chosen && "bg-raised",
                  )}
                >
                  {row}
                </button>
              ) : (
                <div className="flex items-center gap-2 py-2">{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
