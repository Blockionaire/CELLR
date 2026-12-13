"use client";

import { cloneElement, useId, useRef, type ReactElement } from "react";
import { placePopover, popoverSupported } from "./popover-position";

interface TooltipProps {
  /** A few words. Never the only place something is said: a finger cannot hover. */
  content: string;
  /** The one control it describes (a button, a link). It keeps its own accessible name. */
  children: ReactElement<{ "aria-describedby"?: string }>;
}

/**
 * Design System 2.0: a hint beside a control, for a mouse that rests on it and for keyboard focus. On a phone there
 * is no hover, so a tooltip only ever REPEATS or adds a nicety (a shortcut, the full name of a truncated label);
 * whatever a person needs is on the screen without it. The control is described by it for assistive tech
 * (aria-describedby), shown or not. Escape puts it away. Popover API, so it is never clipped by a card.
 */
export function Tooltip({ content, children }: TooltipProps) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const show = () => {
    if (!anchor.current || !tip.current || !popoverSupported()) return;
    if (tip.current.matches(":popover-open")) return;
    tip.current.showPopover();
    placePopover(anchor.current, tip.current, { align: "center", prefer: "above" });
  };
  const hide = () => {
    if (tip.current?.matches?.(":popover-open")) tip.current.hidePopover();
  };
  return (
    <span
      ref={anchor}
      className="inline-flex"
      onPointerEnter={(e) => e.pointerType === "mouse" && show()}
      onPointerLeave={hide}
      onFocus={(e) => e.target.matches(":focus-visible") && show()}
      onBlur={hide}
      onKeyDown={(e) => e.key === "Escape" && hide()}
    >
      {cloneElement(children, { "aria-describedby": id })}
      <span ref={tip} id={id} role="tooltip" popover="manual" className="ds-popover">
        <span className="block max-w-56 rounded-chip bg-ink px-2.5 py-1.5 text-caption text-canvas shadow-floating">
          {content}
        </span>
      </span>
    </span>
  );
}
