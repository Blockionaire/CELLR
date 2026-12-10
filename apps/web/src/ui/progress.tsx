import type { ReactNode } from "react";
import { cn } from "./cn";
import { CheckIcon } from "./icons";

/**
 * Design System 2.0: progress that is KNOWN. Every one of these shows a real count: 3 of 12 photos read, step 2 of
 * 3, 38 of 48 places filled. There is deliberately no "indeterminate" bar here: a bar that moves without knowing how
 * far it is claims progress it cannot show. For a wait of unknown length use what the app already has, which claims
 * nothing: the reading line (`.reading-line`) or a button's own spinner.
 */

const clamp = (value: number, max: number) =>
  max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));

type Tone = "accent" | "ready" | "peak" | "fading" | "neutral";
const FILL: Record<Tone, string> = {
  accent: "bg-accent-fg",
  ready: "bg-ready",
  peak: "bg-peak",
  fading: "bg-fading",
  neutral: "bg-ink-3",
};
const STROKE: Record<Tone, string> = {
  accent: "stroke-accent-fg",
  ready: "stroke-ready",
  peak: "stroke-peak",
  fading: "stroke-fading",
  neutral: "stroke-ink-3",
};

interface ProgressBarProps {
  value: number;
  max?: number;
  /** What is being counted: "Photos read". */
  label: string;
  /** How a screen reader says the value: "3 of 12". Defaults to a percentage. */
  valueText?: string;
  tone?: Tone;
  size?: "sm" | "md";
  /** Write the label and the value above the bar as well ("Rack A · 38 of 48"), not only for a screen reader. */
  caption?: boolean;
  className?: string;
}

export function ProgressBar({
  caption = false,
  label,
  valueText,
  className,
  ...rest
}: ProgressBarProps) {
  if (!caption) return <Bar label={label} valueText={valueText} className={className} {...rest} />;
  return (
    <div className={className}>
      <p aria-hidden="true" className="mb-1.5 flex items-baseline justify-between gap-3 text-small">
        <span className="min-w-0 truncate text-ink">{label}</span>
        {valueText && <span className="shrink-0 text-ink-3">{valueText}</span>}
      </p>
      <Bar label={label} valueText={valueText} {...rest} />
    </div>
  );
}

function Bar({
  value,
  max = 100,
  label,
  valueText,
  tone = "accent",
  size = "md",
  className,
}: Omit<ProgressBarProps, "caption" | "valueText" | "className"> & {
  valueText?: string | undefined;
  className?: string | undefined;
}) {
  const part = clamp(value, max);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(max, Math.max(0, value))}
      aria-valuetext={valueText}
      className={cn(
        "w-full overflow-hidden rounded-full bg-chart-muted",
        size === "sm" ? "h-1" : "h-2",
        className,
      )}
    >
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-slow ease-cellr",
          FILL[tone],
        )}
        style={{ width: `${part * 100}%` }}
      />
    </div>
  );
}

interface ProgressRingProps {
  value: number;
  max?: number;
  label: string;
  valueText?: string;
  tone?: Tone;
  /** Outer size in px. */
  size?: number;
  thickness?: number;
  /** What stands in the middle (the number itself, an icon). */
  children?: ReactNode;
  className?: string;
}

export function ProgressRing({
  value,
  max = 100,
  label,
  valueText,
  tone = "accent",
  size = 56,
  thickness = 5,
  children,
  className,
}: ProgressRingProps) {
  const r = (size - thickness) / 2;
  const around = 2 * Math.PI * r;
  const part = clamp(value, max);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(max, Math.max(0, value))}
      aria-valuetext={valueText}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={thickness}
          className="stroke-chart-muted"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={around}
          strokeDashoffset={around * (1 - part)}
          className={cn(
            "transition-[stroke-dashoffset] duration-slow ease-cellr",
            STROKE[tone],
            part === 0 && "opacity-0",
          )}
        />
      </svg>
      {children !== undefined && (
        <span className="absolute inset-0 grid place-items-center">{children}</span>
      )}
    </div>
  );
}

interface ProgressStepsProps {
  /** The names of the steps, in order. */
  steps: readonly string[];
  /** The step the person is on, from 0. */
  current: number;
  /** The list's name: "Adding a bottle". */
  label: string;
  className?: string;
}

/** Where you are in a short flow of named steps (2 to 5). The current step is announced as such. */
export function ProgressSteps({ steps, current, label, className }: ProgressStepsProps) {
  return (
    <ol aria-label={label} className={cn("flex items-center gap-2", className)}>
      {steps.map((step, i) => {
        const state = i < current ? "done" : i === current ? "current" : "todo";
        return (
          <li
            key={step}
            aria-current={state === "current" ? "step" : undefined}
            className={cn("flex min-w-0 items-center gap-2", i > 0 && "flex-1")}
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={cn(
                  "h-px min-w-3 flex-1",
                  state === "todo" ? "bg-hairline" : "bg-accent-fg",
                )}
              />
            )}
            <span
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full text-micro font-medium tnum",
                state === "done" && "bg-accent-fg text-canvas",
                state === "current" && "bg-accent text-accent-ink",
                state === "todo" && "bg-raised text-ink-3",
              )}
            >
              {state === "done" ? <CheckIcon size={14} strokeWidth={2} /> : i + 1}
            </span>
            <span
              className={cn(
                "truncate text-caption",
                state === "current" ? "font-medium text-ink" : "text-ink-3",
                state !== "current" && "sr-only sm:not-sr-only",
              )}
            >
              {step}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
