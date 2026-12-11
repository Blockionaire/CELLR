"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "../cn";
import { niceScale } from "./scale";

export interface LinePoint {
  key: string;
  /** Where on the x axis: "Mar 2026". */
  label: string;
  value: number;
}

interface LineChartProps {
  /** The chart's name: "Purchase value over time". */
  label: string;
  points: readonly LinePoint[];
  /** How the point in view is spoken and how ticks are written. */
  format: (value: number) => string;
  /** Index of the point in view. Defaults to the latest. */
  selected?: number;
  onSelect?: (index: number) => void;
  height?: number;
  className?: string;
}

const W = 320;

/**
 * Design System 2.0 chart kit: one measure over time. A 2 px line, a wash of the same hue under it, hairline grid.
 * Nobody has to hit the line: a finger or the mouse anywhere on the plot picks the nearest point (a vertical
 * hairline finds the date), and the page writes that point out in the frame's readout.
 *
 * For a keyboard and a screen reader the plot is a slider over the points: Arrow keys step, Home and End jump, and
 * the value is spoken ("March 2026: € 1,672"). The axis has round ticks and starts at zero unless every value is far
 * from it, in which case the lowest tick says where it starts (charts/scale.ts).
 */
export function LineChart({
  label,
  points,
  format,
  selected,
  onSelect,
  height = 148,
  className,
}: LineChartProps) {
  const plot = useRef<HTMLDivElement>(null);
  const n = points.length;
  const at = Math.min(n - 1, Math.max(0, selected ?? n - 1));
  const values = points.map((p) => p.value);
  const scale = niceScale(Math.min(...values), Math.max(...values));
  const { base, top } = scale;
  const x = (i: number) => (n === 1 ? W / 2 : (i * W) / (n - 1));
  const y = (v: number) => height - 6 - ((v - base) / (top - base || 1)) * (height - 18);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`);
  const area = `${line.join(" ")} L${W} ${height} L0 ${height} Z`;
  const ticks = [...scale.ticks].reverse();

  const pick = (clientX: number) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box || !onSelect) return;
    const part = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    onSelect(Math.round(part * (n - 1)));
  };
  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    if (e.type === "pointerdown" || e.buttons > 0 || e.pointerType === "mouse") pick(e.clientX);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const to =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? Math.min(n - 1, at + 1)
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? Math.max(0, at - 1)
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? n - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    onSelect?.(to);
  };
  const point = points[at];
  if (!point) return null;
  return (
    <div className={className}>
      <div className="flex gap-2">
        <div
          aria-hidden="true"
          className="flex shrink-0 flex-col justify-between pb-0.5 pt-1.5 text-right text-micro text-ink-3 tnum"
          style={{ height }}
        >
          {ticks.map((t, i) => (
            <span key={i}>{format(t)}</span>
          ))}
        </div>
        <div
          ref={plot}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={n - 1}
          aria-valuenow={at}
          aria-valuetext={`${point.label}: ${format(point.value)}`}
          onPointerDown={onPointer}
          onPointerMove={onPointer}
          onKeyDown={onKeyDown}
          className="relative min-w-0 flex-1 cursor-crosshair touch-pan-y rounded-chip"
          style={{ height }}
        >
          <svg
            viewBox={`0 0 ${W} ${height}`}
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
            aria-hidden="true"
          >
            {ticks.map((t, i) => (
              <line
                key={i}
                x1={0}
                x2={W}
                y1={y(t)}
                y2={y(t)}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                className="stroke-chart-grid"
              />
            ))}
            <path d={area} className="fill-chart-1 opacity-10" />
            <path
              d={line.join(" ")}
              fill="none"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              className="stroke-chart-1"
            />
          </svg>
          {/* the crosshair and its dot are HTML, so the dot stays round whatever the plot's width */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 top-0 w-px bg-ink-3/50"
            style={{ left: `${(x(at) / W) * 100}%` }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-chart-1 ring-2 ring-surface"
            style={{ left: `${(x(at) / W) * 100}%`, top: y(point.value) }}
          />
        </div>
      </div>
      <div
        aria-hidden="true"
        className={cn("mt-1.5 flex justify-between pl-10 text-micro text-ink-3 tnum")}
      >
        <span>{points[0]?.label}</span>
        <span>{points[n - 1]?.label}</span>
      </div>
    </div>
  );
}
