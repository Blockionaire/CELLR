"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Chip } from "./chip";
import { cn } from "./cn";
import { CloseIcon } from "./icons";

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  /** How many things carry it: shown after the label, and never 0 for a chip you can still choose. */
  count?: number;
  /** A dot of colour or a small icon before the label. Decoration: the label carries the meaning. */
  leading?: ReactNode;
}

interface ChipGroupProps<T extends string> {
  /** The group's name: "Wine type". */
  label: string;
  options: readonly ChipOption<T>[];
  /** The chosen values. One at most when `multiple` is false. */
  value: readonly T[];
  onChange: (next: T[]) => void;
  /** Several may be chosen (filters) or one (a mode). Several by default. */
  multiple?: boolean;
  /** With it, a round button at the end takes every choice off; the label names it ("Clear filters"). */
  clearLabel?: string;
  /** One row that scrolls sideways (the default, as the cellar's chips do) or rows that wrap. */
  layout?: "scroll" | "wrap";
  className?: string;
}

/**
 * Design System 2.0: a set of chips that is ONE stop for the Tab key. Arrow keys move between the chips, Home and
 * End jump to the ends, Space or Enter toggles. Each chip is a real button that says whether it is pressed. Counts
 * sit in the chip, so nobody has to choose a filter to find out it is empty.
 */
export function ChipGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  multiple = true,
  clearLabel,
  layout = "scroll",
  className,
}: ChipGroupProps<T>) {
  const group = useRef<HTMLDivElement>(null);
  const toggle = (v: T) => {
    if (value.includes(v)) onChange(value.filter((x) => x !== v));
    else onChange(multiple ? [...value, v] : [v]);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const chips = [...(group.current?.querySelectorAll<HTMLButtonElement>("[data-chip]") ?? [])];
    const at = chips.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const to =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? (at + 1) % chips.length
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? (at - 1 + chips.length) % chips.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? chips.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    chips[to]?.focus();
    chips[to]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  // the one chip the Tab key lands on: the first chosen one, or the first
  const stop = options.find((o) => value.includes(o.value))?.value ?? options[0]?.value;
  return (
    <div
      ref={group}
      role="group"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        "flex gap-2",
        layout === "scroll" ? "-mx-gutter overflow-x-auto px-gutter scrollbar-none" : "flex-wrap",
        className,
      )}
    >
      {options.map((o) => (
        <Chip
          key={o.value}
          data-chip
          selected={value.includes(o.value)}
          tabIndex={o.value === stop ? 0 : -1}
          onClick={() => toggle(o.value)}
          // relative: the count for screen readers is positioned, and must stay inside the row that scrolls
          className="relative inline-flex items-center gap-2"
        >
          {o.leading}
          {o.label}
          {o.count !== undefined && (
            <span className="text-caption font-normal tnum" aria-hidden="true">
              {o.count}
            </span>
          )}
          {o.count !== undefined && <span className="sr-only">, {o.count}</span>}
        </Chip>
      ))}
      {clearLabel && value.length > 0 && (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={() => onChange([])}
          className="grid size-9 shrink-0 place-items-center rounded-full text-ink-2 transition-colors duration-quick hover:bg-raised hover:text-ink"
        >
          <CloseIcon size={16} />
        </button>
      )}
    </div>
  );
}
