import type { ReactNode } from "react";
import { cn } from "@/ui/cn";
import type { PhotoRole } from "./photo-slots";

/**
 * How to photograph a bottle, drawn instead of written: the bottle's outline standing whole inside the frame, the
 * three views as small outlines, and where the photo ends up (the bottle on the shelf of the digital cellar). Lines
 * only, in the current text colour, so they sit on any surface in both themes; all of it is decoration beside words
 * that say the same (`aria-hidden`).
 */

/** The Bordeaux silhouette of `ui/bottle-glyph.tsx`, in the same 100×320 box. */
const BODY =
  "M43 6H57V84C57 104 78 112 78 140V300Q78 312 66 312H34Q22 312 22 300V140C22 112 43 104 43 84Z";

/**
 * A bottle as an outline, by view: the front with its label, the back with a small back label and its lines of text,
 * the extra view turned a little with a mark for "another angle".
 */
export function BottleOutline({
  role = "front",
  dashed = false,
  className,
}: {
  role?: PhotoRole;
  dashed?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 100 320"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("h-full w-auto", className)}
    >
      <g transform={role === "extra" ? "rotate(-9 50 312)" : undefined}>
        <path d={BODY} strokeWidth="5" strokeDasharray={dashed ? "3 11" : undefined} />
        <path d="M42 54H58" strokeWidth="4" />
        {role === "front" && (
          <>
            <rect x="29" y="176" width="42" height="96" rx="3" strokeWidth="4" />
            <path d="M38 206H62M38 226H62" strokeWidth="4" />
          </>
        )}
        {role === "back" && (
          <>
            <rect x="32" y="196" width="36" height="70" rx="3" strokeWidth="4" />
            <path d="M40 214H60M40 228H60M40 242H52" strokeWidth="3" />
          </>
        )}
      </g>
      {role === "extra" && (
        <path d="M70 34a30 30 0 0 1 18 26M88 60l-11-4M88 60l3-12" strokeWidth="5" />
      )}
    </svg>
  );
}

/** The four corners of the scan screen's viewfinder (`FramingGuide`), around whatever is being framed. */
function Corners({ className }: { className?: string }) {
  const corner = "absolute size-3.5 border-hero-gold";
  return (
    <span aria-hidden="true" className={cn("pointer-events-none absolute", className)}>
      <span className={cn(corner, "left-0 top-0 rounded-tl-[8px] border-l-2 border-t-2")} />
      <span className={cn(corner, "right-0 top-0 rounded-tr-[8px] border-r-2 border-t-2")} />
      <span className={cn(corner, "bottom-0 left-0 rounded-bl-[8px] border-b-2 border-l-2")} />
      <span className={cn(corner, "bottom-0 right-0 rounded-br-[8px] border-b-2 border-r-2")} />
    </span>
  );
}

/** The bottle standing whole in the frame, with air above and below: what a good photo looks like. */
export function FramedBottle({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("relative grid aspect-[3/4] shrink-0 place-items-center", className)}
    >
      <Corners className="inset-0" />
      <BottleOutline className="h-[78%] text-hero-gold" />
    </span>
  );
}

/**
 * The framing guide of the photo sheet: the framed bottle, and beside it the two or three things that matter
 * (`children`: a short list). Always on the deep wine of the hero, the same in both themes.
 */
export function BottleGuide({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex items-center gap-4 rounded-card bg-hero p-4 text-hero-ink ring-1 ring-hairline",
        className,
      )}
      data-testid="bottle-guide"
    >
      <FramedBottle className="w-16" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
