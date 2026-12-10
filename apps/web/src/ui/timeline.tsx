import type { ReactNode } from "react";
import { cn } from "./cn";

/**
 * Design System 2.0: things that happened, in order (a bottle's life, the cellar's history, a tasting journal). A
 * real ordered list; a group is a day or a month with its own heading. The rail and the dots are decoration: the
 * order is in the markup.
 */
export function Timeline({
  label,
  children,
  className,
}: {
  /** The list's name: "History of this bottle". */
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <ol aria-label={label} className={cn("flex flex-col", className)}>
      {children}
    </ol>
  );
}

/** A day or a month of events, under its own heading. Put `TimelineItem`s inside. */
export function TimelineGroup({
  title,
  children,
  as: Heading = "h3",
}: {
  title: string;
  children: ReactNode;
  as?: "h3" | "h4";
}) {
  return (
    <li className="pb-4 last:pb-0">
      <Heading className="eyebrow mb-3">{title}</Heading>
      <ol className="flex flex-col">{children}</ol>
    </li>
  );
}

type Tone = "neutral" | "accent" | "young" | "ready" | "peak" | "fading";
const DOT: Record<Tone, string> = {
  neutral: "bg-ink-3",
  accent: "bg-accent-fg",
  young: "bg-young",
  ready: "bg-ready",
  peak: "bg-peak",
  fading: "bg-fading",
};

interface TimelineItemProps {
  title: ReactNode;
  /** When, or by whom: "12 March · Sanne". */
  meta?: ReactNode;
  /** A picture or an icon in place of the dot (a wine's thumbnail). */
  marker?: ReactNode;
  tone?: Tone;
  /** More about the event: a note, a rating. */
  children?: ReactNode;
}

export function TimelineItem({
  title,
  meta,
  marker,
  tone = "neutral",
  children,
}: TimelineItemProps) {
  return (
    <li className="group relative flex gap-3 pb-5 last:pb-0">
      {/* the rail: from this marker down to the next one */}
      <span
        aria-hidden="true"
        className={cn(
          "absolute bottom-0 top-6 w-px bg-hairline group-last:hidden",
          marker ? "left-5" : "left-[5px]",
        )}
      />
      {marker ? (
        <span className="relative grid size-10 shrink-0 place-items-center">{marker}</span>
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "relative mt-1.5 size-[11px] shrink-0 rounded-full ring-2 ring-canvas",
            DOT[tone],
          )}
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-body text-ink">{title}</p>
        {meta && <p className="text-small text-ink-3">{meta}</p>}
        {children && <div className="mt-2 text-small text-ink-2">{children}</div>}
      </div>
    </li>
  );
}
