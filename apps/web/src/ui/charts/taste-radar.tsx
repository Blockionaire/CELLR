import { cn } from "../cn";

export interface TasteAxis {
  key: string;
  /** "Body", "Tannin". */
  label: string;
  /** 0 to `max`. */
  value: number;
}

interface TasteRadarProps {
  /** What it is a profile of: "Taste profile of Château Musar 2016". */
  label: string;
  /** Three to eight axes, clockwise from the top. */
  axes: readonly TasteAxis[];
  max?: number;
  /** How one axis is spoken: (axis) → "Body 4 of 5". */
  describe: (axis: TasteAxis) => string;
  size?: number;
  className?: string;
}

/**
 * Design System 2.0 chart kit: a taste profile as a shape. A radar says "what kind of wine is this" at a glance
 * (broad and round, or tall and lean); it is poor at exact values, so the page always lists the values beside it,
 * and assistive tech gets every axis in words. One profile, one colour: a second shape on top would need a legend
 * and a second hue, and is better shown as two small radars side by side.
 */
export function TasteRadar({
  label,
  axes,
  max = 5,
  describe,
  size = 220,
  className,
}: TasteRadarProps) {
  const c = size / 2;
  const r = c - 34;
  const angle = (i: number) => (Math.PI * 2 * i) / axes.length - Math.PI / 2;
  const at = (i: number, part: number) =>
    [c + Math.cos(angle(i)) * r * part, c + Math.sin(angle(i)) * r * part] as const;
  const ring = (part: number) =>
    axes
      .map((_, i) =>
        at(i, part)
          .map((v) => v.toFixed(1))
          .join(","),
      )
      .join(" ");
  const shape = axes
    .map((a, i) =>
      at(i, Math.min(1, Math.max(0, a.value / max)))
        .map((v) => v.toFixed(1))
        .join(","),
    )
    .join(" ");
  return (
    <div
      role="img"
      aria-label={`${label}. ${axes.map(describe).join(", ")}.`}
      className={cn("relative shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {[1 / 3, 2 / 3, 1].map((part) => (
          <polygon
            key={part}
            points={ring(part)}
            fill="none"
            strokeWidth={1}
            className="stroke-chart-grid"
          />
        ))}
        {axes.map((a, i) => {
          const [x, y] = at(i, 1);
          return (
            <line
              key={a.key}
              x1={c}
              y1={c}
              x2={x}
              y2={y}
              strokeWidth={1}
              className="stroke-chart-grid"
            />
          );
        })}
        <polygon points={shape} className="fill-chart-1 opacity-15" />
        <polygon
          points={shape}
          fill="none"
          strokeWidth={2}
          strokeLinejoin="round"
          className="stroke-chart-1"
        />
        {axes.map((a, i) => {
          const [x, y] = at(i, Math.min(1, Math.max(0, a.value / max)));
          return (
            <circle
              key={a.key}
              cx={x}
              cy={y}
              r={4}
              strokeWidth={2}
              className="fill-chart-1 stroke-surface"
            />
          );
        })}
      </svg>
      {axes.map((a, i) => {
        const [x, y] = at(i, 1.24);
        return (
          <span
            key={a.key}
            aria-hidden="true"
            className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-micro text-ink-2"
            style={{ left: x, top: y }}
          >
            {a.label}
          </span>
        );
      })}
    </div>
  );
}
