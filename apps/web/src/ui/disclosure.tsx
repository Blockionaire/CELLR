"use client";

import { motion, useReducedMotion } from "motion/react";
import { useId, useState, type ReactNode } from "react";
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
  /** The panel's id, for a control elsewhere that opens it (`aria-controls`); made up when left out. */
  id?: string | undefined;
  className?: string | undefined;
  buttonClassName?: string | undefined;
  panelClassName?: string | undefined;
}

/**
 * SHOW MORE, IN PLACE. A real button (`aria-expanded`, `aria-controls`) that opens a panel below it; the content
 * pushes what follows down and nothing else moves. Several on a screen are independent of each other.
 *
 * Closed, the panel is `hidden`. Opening and closing glide (height and opacity); with reduced motion the state
 * simply changes. The app-wide `MotionConfig reducedMotion="user"` only drops transforms, and a height is not one,
 * so reduced motion has its own branch here: no animated element at all.
 */
export function Disclosure({
  summary,
  children,
  defaultOpen = false,
  open: controlled,
  onOpenChange,
  heading = null,
  aside,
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
      {reduced ? (
        <div id={panelId} hidden={!open} className={panelClassName}>
          {children}
        </div>
      ) : (
        <motion.div
          id={panelId}
          hidden={!open && !closing}
          initial={false}
          animate={open ? { height: "auto", opacity: 1 } : { height: 0, opacity: 0 }}
          transition={spring.glide}
          onAnimationComplete={() => setClosing(false)}
          className={cn("overflow-hidden", panelClassName)}
        >
          {children}
        </motion.div>
      )}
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
        "shrink-0 text-ink-3 motion-safe:transition-transform motion-safe:duration-200",
        open && "rotate-180",
      )}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
