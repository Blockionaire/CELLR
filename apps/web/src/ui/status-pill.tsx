import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

/**
 * Design System 2.0: a state in a word, with a dot of its colour. The word carries the meaning; the colour only
 * repeats it. The four maturity tones are a wine's place in its life and nothing else; info, success, warning and
 * danger are for everything that is not a wine's maturity.
 */
export const statusPillStyles = cva(
  "inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full font-medium",
  {
    variants: {
      tone: {
        neutral: "bg-raised text-ink-2",
        accent: "bg-accent/10 text-accent-fg",
        young: "bg-young-bg text-young-ink",
        ready: "bg-ready-bg text-ready-ink",
        peak: "bg-peak-bg text-peak-ink",
        fading: "bg-fading-bg text-fading-ink",
        info: "bg-tone-info-bg text-tone-info-ink",
        success: "bg-tone-success-bg text-tone-success-ink",
        warning: "bg-tone-warning-bg text-tone-warning-ink",
        danger: "bg-tone-danger-bg text-tone-danger-ink",
      },
      size: { sm: "h-6 px-2.5 text-caption", md: "h-8 px-3 text-small" },
    },
    defaultVariants: { tone: "neutral", size: "sm" },
  },
);

const DOT: Record<NonNullable<VariantProps<typeof statusPillStyles>["tone"]>, string> = {
  neutral: "bg-ink-3",
  accent: "bg-accent-fg",
  young: "bg-young",
  ready: "bg-ready",
  peak: "bg-peak",
  fading: "bg-fading",
  info: "bg-young",
  success: "bg-ready",
  warning: "bg-peak",
  danger: "bg-fading",
};

interface StatusPillProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof statusPillStyles> {
  /** The dot of colour before the word. On by default. */
  dot?: boolean;
}

export function StatusPill({
  tone,
  size,
  dot = true,
  className,
  children,
  ...rest
}: StatusPillProps) {
  return (
    <span className={cn(statusPillStyles({ tone, size }), className)} {...rest}>
      {dot && (
        <span
          aria-hidden="true"
          className={cn("size-1.5 shrink-0 rounded-full", DOT[tone ?? "neutral"])}
        />
      )}
      <span className="truncate">{children}</span>
    </span>
  );
}
