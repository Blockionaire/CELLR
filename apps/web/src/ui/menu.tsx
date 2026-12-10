"use client";

import {
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "./cn";
import { placePopover, popoverSupported, type Align } from "./popover-position";

export interface MenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  /** "danger" for an action that removes something. */
  tone?: "default" | "danger";
  disabled?: boolean;
}

interface MenuProps {
  /** The button's and the menu's name: "More actions". */
  label: string;
  items: readonly MenuItem[];
  /** What the button shows (an icon). */
  children: ReactNode;
  /** The button's classes: `buttonStyles({ variant: "secondary", size: "icon" })`. */
  triggerClassName?: string;
  align?: Align;
}

const neverChanges = () => () => {};

/**
 * Design System 2.0: a short list of actions behind one button. Built on the browser's Popover API: it opens in the
 * top layer (above sheets and sticky bars, no z-index), a tap outside or Escape closes it, and focus goes back to the
 * button, all without code of ours.
 *
 * Ours is the menu pattern: the first item takes focus when it opens; Arrow keys, Home and End move; Enter or Space
 * chooses; Tab closes and moves on. In a browser without the Popover API it is a plain disclosure under its button.
 */
export function Menu({ label, items, children, triggerClassName, align = "end" }: MenuProps) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The server and the first client render say "supported"; the real answer follows right after hydration.
  const native = useSyncExternalStore(neverChanges, popoverSupported, () => true);

  const close = () => {
    if (native) menu.current?.hidePopover?.();
    else setOpen(false);
  };
  const itemsIn = () => [
    ...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ??
      []),
  ];
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = itemsIn();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to =
      e.key === "ArrowDown"
        ? (at + 1) % all.length
        : e.key === "ArrowUp"
          ? (at - 1 + all.length) % all.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? all.length - 1
              : -1;
    if (to >= 0) {
      e.preventDefault();
      all[to]?.focus();
    } else if (e.key === "Tab") close();
    else if (e.key === "Escape" && !native) {
      close();
      button.current?.focus();
    }
  };

  return (
    <span className="relative inline-flex">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        className={triggerClassName}
        {...(native ? { popoverTarget: id } : { onClick: () => setOpen((o) => !o) })}
      >
        {children}
      </button>
      <div
        ref={menu}
        id={id}
        role="menu"
        aria-label={label}
        onKeyDown={onKeyDown}
        {...(native
          ? {
              popover: "auto" as const,
              className: "ds-popover",
              // placed before it is shown, so it never appears in one place and jumps to another
              onBeforeToggle: (e: { newState?: string }) => {
                if (e.newState === "open" && button.current && menu.current)
                  placePopover(button.current, menu.current, {
                    align,
                    estimatedHeight: items.length * 44 + 12,
                  });
              },
              onToggle: (e: { newState?: string }) => {
                const now = e.newState === "open";
                setOpen(now);
                if (now) itemsIn()[0]?.focus();
              },
            }
          : {
              hidden: !open,
              className: cn(
                "absolute top-full z-50 mt-1.5",
                align === "start" ? "left-0" : "right-0",
              ),
            })}
      >
        <div className="min-w-52 rounded-tile bg-surface p-1.5 shadow-overlay ring-1 ring-hairline">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              onClick={() => {
                close();
                item.onSelect();
              }}
              className={cn(
                "flex h-11 w-full items-center gap-3 rounded-control px-3 text-left text-body transition-colors duration-quick",
                "hover:bg-raised focus-visible:bg-raised disabled:opacity-45",
                item.tone === "danger" ? "text-danger" : "text-ink",
              )}
            >
              {item.icon && <span className="shrink-0 text-ink-2">{item.icon}</span>}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </span>
  );
}
