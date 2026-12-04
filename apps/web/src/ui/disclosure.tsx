"use client";

import { motion, type Transition } from "motion/react";
import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "./cn";
import { spring } from "./motion";

export interface DisclosureProps {
  /** What is always shown: the content of the button that opens and closes the panel. */
  summary: ReactNode;
  /** The panel: shown when open, `hidden` when closed (not in the tab order, not read out). */
  children: ReactNode;
  /** Where it starts, when it keeps its own state. */
  defaultOpen?: boolean | undefined;
  /** Its state, when the parent keeps it (with `onOpenChange`). */
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  /**
   * The heading the button sits in (the button is the heading's content, as the disclosure pattern asks); null for
   * a disclosure that is not a section of its own.
   */
  heading?: "h3" | "h4" | null | undefined;
  /**
   * Controls beside the button, in the same row: links and other buttons. They are siblings of the button, never
   * inside it (a link in a button cannot be reached or named).
   */
  aside?: ReactNode;
  /**
   * Ids of what names the button and what describes it, when only part of the summary is its name (a card whose
   * name is the wine, with its figures beside it as the description). Left out, the whole summary is the name.
   */
  labelledBy?: string | undefined;
  describedBy?: string | undefined;
  /** The panel's id, for a control elsewhere that opens it (`aria-controls`); made up when left out. */
  id?: string | undefined;
  className?: string | undefined;
  buttonClassName?: string | undefined;
  panelClassName?: string | undefined;
}

const REDUCED = "(prefers-reduced-motion: reduce)";
/**
 * Whether the person asked for less motion, safe for a page the server drew first: the server and the first draw in
 * the browser both say "no" (so the two match), and the browser's real answer follows at once (the pattern of
 * features/cellar/cellar-3d-view.tsx).
 */
const useReducedMotion = () =>
  useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(REDUCED);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );

/** How the panel moves: a glide, or with reduced motion no movement at all (the state simply changes). */
export const disclosureTransition = (reduced: boolean): Transition =>
  reduced ? { duration: 0 } : spring.glide;

/**
 * With reduced motion the open panel is whole and opaque from the very first frame, by the style sheet: these win
 * over the height and opacity Motion writes on the element. Motion applies even an instant (zero-length) change
 * only after React has committed: from an effect, and its "auto" height after a measurement in its next animation
 * frame. The panel is shown (`hidden` lifted) in the commit itself, so for a frame or more it stood at the closed
 * glide's height 0 and opacity 0. The media query needs no script, so it also holds before the page has come to
 * life and in the first draw after, when `useReducedMotion` still says "no" (the server's answer).
 */
export const REDUCED_PANEL = "motion-reduce:h-auto! motion-reduce:opacity-100!";

/**
 * SHOW MORE, IN PLACE. A real button (`aria-expanded`, `aria-controls`) that opens a panel below it; the content
 * pushes what follows down and nothing else moves. Several on a screen are independent of each other.
 *
 * Closed, the panel is `hidden` and `inert`: nothing in it can be focused or read, also while it glides shut (it is
 * `inert` from the moment it closes, `hidden` once the glide has ended). Opening and closing glide (height and
 * opacity); with reduced motion the state simply changes. The app-wide `MotionConfig reducedMotion="user"` only
 * drops transforms, and a height is not one, so reduced motion is handled here: the same element (what the server
 * drew is what every browser brings to life, whatever it prefers), moved without a duration, and held whole and
 * opaque by the style sheet while it is shown (`REDUCED_PANEL`), so it is open in the very frame it opens.
 */
export function Disclosure({
  summary,
  children,
  defaultOpen = false,
  open: controlled,
  onOpenChange,
  heading = null,
  aside,
  labelledBy,
  describedBy,
  id,
  className,
  buttonClassName,
  panelClassName,
}: DisclosureProps) {
  const [own, setOwn] = useState(defaultOpen);
  const open = controlled ?? own;
  const reduced = useReducedMotion();
  const made = useId();
  const panelId = id ?? `${made}-panel`;
  // While it glides shut the panel is still shown; it is hidden once the glide has ended.
  const [closing, setClosing] = useState(false);
  const toggle = () => {
    const next = !open;
    if (!next && !reduced) setClosing(true);
    if (controlled === undefined) setOwn(next);
    onOpenChange?.(next);
  };
  const button = (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={panelId}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onClick={toggle}
      className={cn(
        "flex min-h-11 w-full min-w-0 items-center gap-3 rounded-control text-left",
        buttonClassName,
      )}
    >
      <span className="min-w-0 flex-1">{summary}</span>
      <Chevron open={open} />
    </button>
  );
  const Heading = heading;
  const head = Heading ? <Heading className="min-w-0 flex-1">{button}</Heading> : button;
  return (
    <div className={className} data-open={open ? "true" : "false"}>
      {aside ? (
        <div className="flex min-w-0 items-center gap-2">
          {Heading ? head : <div className="min-w-0 flex-1">{head}</div>}
          {aside}
        </div>
      ) : (
        head
      )}
      <motion.div
        id={panelId}
        hidden={!open && !closing}
        inert={!open}
        initial={false}
        animate={open ? { height: "auto", opacity: 1 } : { height: 0, opacity: 0 }}
        transition={disclosureTransition(reduced)}
        onAnimationComplete={() => setClosing(false)}
        className={cn("overflow-hidden", REDUCED_PANEL, panelClassName)}
      >
        {children}
      </motion.div>
    </div>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn(
        "shrink-0 text-ink-3 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-cellr",
        open && "rotate-180",
      )}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
