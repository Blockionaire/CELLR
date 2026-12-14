"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { cn } from "./cn";
import { CloseIcon } from "./icons";

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string | undefined;
  children: ReactNode;
  closeLabel?: string;
  /**
   * The content brings its own heading (a bottle's preview): the title is kept for screen readers only and the
   * close button floats in the corner, so the content can start right under the handle.
   */
  bare?: boolean;
  /**
   * Design System 2.0, opt-in: actions that stay in view under content that scrolls (Save, Add 3 bottles). Without
   * it the sheet is drawn exactly as before.
   */
  footer?: ReactNode;
}

/** How many sheets are open now (see the scroll lock). */
let openSheets = 0;

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Bottom sheet on phones, centred dialog on larger screens.
 * Built on the native <dialog>: focus trap, Escape, inert background and top-layer stacking come from
 * the browser, and nothing is injected into <head> (which our strict nonce-based CSP would block).
 * Drag the handle down to dismiss.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  closeLabel,
  bare = false,
  footer,
}: SheetProps) {
  const tc = useTranslations("common");
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ startY: number; startT: number } | null>(null);

  // Open / close the native dialog in step with the `open` prop.
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setClosing(false);
      setDragY(0);
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  // Lock page scroll while open (a class, not injected CSS). Counted: a sheet opened from a sheet (a confirmation
  // from the sommelier's history) must not unlock the page under the one that stays open.
  useEffect(() => {
    if (!open) return;
    openSheets += 1;
    document.documentElement.classList.add("overflow-hidden");
    return () => {
      openSheets -= 1;
      if (openSheets === 0) document.documentElement.classList.remove("overflow-hidden");
    };
  }, [open]);

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, prefersReducedMotion() ? 0 : 160);
  }, [closing, onClose]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { startY: e.clientY, startT: e.timeStamp };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) setDragY(Math.max(0, e.clientY - drag.current.startY));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d) return;
    const distance = e.clientY - d.startY;
    const velocity = distance / Math.max(1, e.timeStamp - d.startT);
    if (distance > 120 || velocity > 0.6) requestClose();
    else setDragY(0);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      // Escape / native close → keep React state in sync (cancel fires first; we animate out ourselves).
      // Only this dialog's own events: React hands a sheet the cancel and close of a sheet opened inside it (a
      // confirmation from the sommelier's history), which must not close the one around it.
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        requestClose();
      }}
      onClose={(e) => {
        if (e.target === e.currentTarget && open) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) requestClose();
      }}
      data-closing={closing || undefined}
      className={cn(
        "m-0 mt-auto w-full max-w-none overflow-visible border-0 bg-transparent p-0 text-ink",
        "md:m-auto md:max-w-md",
        "backdrop:bg-black/45 backdrop:backdrop-blur-[3px]",
      )}
    >
      <div
        style={{
          transform: dragY ? `translateY(${dragY}px)` : undefined,
          transition: dragging ? "none" : undefined,
        }}
        className={cn(
          "sheet-panel relative flex max-h-[88dvh] flex-col rounded-t-sheet bg-surface shadow-raised ring-1 ring-hairline md:rounded-sheet",
          "pb-[max(1.25rem,env(safe-area-inset-bottom))]",
        )}
      >
        <div
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="flex shrink-0 cursor-grab touch-none flex-col items-center pb-1 pt-3 md:hidden"
          aria-hidden="true"
        >
          <span
            className="h-1.5 w-11 rounded-full"
            style={{ backgroundColor: "color-mix(in srgb, var(--ink) 24%, transparent)" }}
          />
        </div>
        <div
          className={cn(
            "flex items-start justify-between gap-4 px-5",
            bare
              ? "pointer-events-none absolute inset-x-0 top-3 z-10 md:top-4"
              : "pb-2 pt-2 md:pt-6",
          )}
        >
          {/* min-w-0 + break-words: a long word (a wine's name without spaces) wraps here instead of pushing the
              header, and the close button, past the edge of the screen, where a sideways swipe could reach it. */}
          <div className={cn("min-w-0 flex-1", bare && "sr-only")}>
            <h2 id={titleId} className="break-words font-display text-headline">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 break-words text-small text-ink-2">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label={closeLabel ?? tc("close")}
            className={cn(
              "-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink",
              bare && "pointer-events-auto ml-auto",
            )}
          >
            <CloseIcon size={20} />
          </button>
        </div>
        <div className={cn("overflow-y-auto px-5 pb-2", bare && "pt-2 md:pt-6")}>{children}</div>
        {footer && <div className="shrink-0 border-t border-hairline px-5 pt-3">{footer}</div>}
      </div>
    </dialog>
  );
}
