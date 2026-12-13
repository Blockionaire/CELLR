import { cn } from "../cn";

interface SparklineProps {
  /** Real values in order, oldest first. Fewer than two draws nothing. */
  values: readonly number[];
  width?: number;
  height?: number;
  className?: string;
}

/**
 * Design System 2.0 chart kit: the shape of a number over time, beside that number. Decoration for a stat tile: it
 * has no axis and no values of its own, so it is hidden from assistive tech and the tile's text carries the facts.
 * A 2 px line, and a dot with a ring of the surface on the latest value.
 */
export function Sparkline({ values, width = 88, height = 32, className }: SparklineProps) {
  if (values.length < 2) return null;
  const pad = 5;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const x = (i: number) => pad + (i * (width - 2 * pad)) / (values.length - 1);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - 2 * pad);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const last = values.length - 1;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className={cn("overflow-visible", className)}
    >
      <path
        d={d}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-chart-1"
      />
      <circle
        cx={x(last)}
        cy={y(values[last]!)}
        r={4}
        strokeWidth={2}
        className="fill-chart-1 stroke-surface"
      />
    </svg>
  );
}
