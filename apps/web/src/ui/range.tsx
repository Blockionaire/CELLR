"use client";

import { useId, useState } from "react";
import { cn } from "./cn";
import { MinusIcon, PlusIcon } from "./icons";

export interface RangeProps {
  /** What is being chosen ("People"): the visible label, and the name of the group and of the slider. */
  label: string;
  /**
   * The number field's own name ("Number of people"), so the slider and the field are told apart by name. Left out:
   * the label with the range that can be typed ("People (1–500)").
   */
  inputLabel?: string | undefined;
  value: number;
  onChange: (value: number) => void;
  min: number;
  /** The slider's own top. A number typed beyond it (up to `inputMax`) makes the slider reach that far. */
  max: number;
  step?: number | undefined;
  /** How far the number field may go; `max` when left out. */
  inputMax?: number | undefined;
  /** The names of the two step buttons ("Fewer", "More"). */
  decreaseLabel: string;
  increaseLabel: string;
  /** How a value is said to assistive technology ("6 people"); the plain number when left out. */
  valueText?: ((value: number) => string) | undefined;
  /** The locale the number is written and read in (a Dutch "1,5"; "1.000" is a thousand). */
  locale?: string | undefined;
  /** The number field is described by this element (a message about what was typed), and invalid while it is. */
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  disabled?: boolean | undefined;
  className?: string | undefined;
}

/** A value held to the range and to whole steps from `min` (floats tidied: 0.1 + 0.2 is 0.3). */
export function snapToStep(value: number, min: number, max: number, step = 1): number {
  if (!Number.isFinite(value)) return min;
  const held = Math.min(max, Math.max(min, value));
  const snapped = min + Math.round((held - min) / step) * step;
  const decimals = Math.max(decimalsOf(step), decimalsOf(min));
  return Math.min(max, Math.max(min, Number(snapped.toFixed(decimals))));
}
const decimalsOf = (n: number) => (String(n).split(".")[1] ?? "").length;

/**
 * A typed number, with a comma or a point for the decimals; null when it is not a number. With a `locale`, a number
 * written with that locale's thousands separator is read as thousands ("1.000" in Dutch, "1,000" in English is a
 * thousand, never one).
 */
export function parseNumber(text: string, locale?: string): number | null {
  let tidy = text.trim().replace(/\s/g, "");
  const group = locale ? groupSeparator(locale) : null;
  if (group && /^\d{1,3}(?:[.,]\d{3})+$/.test(tidy) && !tidy.replaceAll(group, "").match(/[.,]/))
    tidy = tidy.replaceAll(group, "");
  tidy = tidy.replace(",", ".");
  if (!/^\d+(?:\.\d*)?$|^\.\d+$/.test(tidy)) return null;
  const value = Number(tidy);
  return Number.isFinite(value) ? value : null;
}
const groupSeparator = (locale: string) =>
  new Intl.NumberFormat(locale).formatToParts(1000).find((p) => p.type === "group")?.value ?? null;

/** How far the slider reaches: its own top, or as far as the value that was typed. */
export const sliderMaxFor = (value: number, max: number, inputMax = max) =>
  Math.min(inputMax, Math.max(max, value));

/**
 * ONE NUMBER, THREE WAYS. A compact native range slider (drag, tap, arrow keys, Home and End: the browser's own),
 * a − and a + button, and the number itself in a field that can be typed in. All three change the same value, kept
 * to the range and the step. Each control is at least 44 px to the touch.
 *
 * On one row (−, slider, +, field) when the component is at least 20rem (320 px) wide; narrower, the field moves up onto
 * the label's row, at its right, so the slider keeps a track wide enough to aim at (at 320 px a phone's planner is
 * 252 px wide: on one row its track was 76 px, about 3 px a person). The order for the keyboard and a screen reader
 * stays −, slider, +, field either way.
 *
 * It announces nothing itself (`aria-live="off"`): in a conversation, which is a live region already, a slider that
 * spoke every value would be read over the answer. What a change means is said once, by whoever uses this.
 */
export function Range({
  label,
  inputLabel,
  value,
  onChange,
  min,
  max,
  step = 1,
  inputMax,
  decreaseLabel,
  increaseLabel,
  valueText,
  locale,
  describedBy,
  invalid = false,
  disabled = false,
  className,
}: RangeProps) {
  const id = useId();
  const top = inputMax ?? max;
  const sliderMax = sliderMaxFor(value, max, top);
  const set = (next: number) => {
    const held = snapToStep(next, min, top, step);
    if (held !== value) onChange(held);
  };
  const written = (n: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: decimalsOf(step) }).format(n);
  // What is being typed, until it is a number: the field never fights the keyboard.
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const typed = draft === null ? null : parseNumber(draft, locale);
    if (typed !== null) set(typed);
    setDraft(null);
  };
  const stepButton =
    "grid size-11 shrink-0 place-items-center rounded-full bg-raised text-ink transition-colors duration-150 ease-cellr hover:bg-hairline disabled:opacity-35";
  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      aria-live="off"
      className={cn("@container min-w-0", className)}
    >
      {/* From 20rem one row leaves the track at least 144 px (320 − 2 × 44 − 64 − 3 × 8); narrower, two rows. */}
      <div className="grid min-w-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-x-2 gap-y-1 @min-[20rem]:grid-cols-[2.75rem_minmax(0,1fr)_2.75rem_4rem]">
        <span
          id={`${id}-label`}
          className="col-start-1 col-end-4 row-start-1 pr-[4.5rem] text-caption font-medium text-ink-2 @min-[20rem]:col-end-5 @min-[20rem]:pr-0"
        >
          {label}
        </span>
        <button
          type="button"
          className={cn(stepButton, "col-start-1 row-start-2")}
          aria-label={`${label}: ${decreaseLabel}`}
          disabled={disabled || value <= min}
          onClick={() => set(value - step)}
        >
          <MinusIcon />
        </button>
        <input
          type="range"
          aria-labelledby={`${id}-label`}
          aria-valuetext={valueText?.(value)}
          min={min}
          max={sliderMax}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => set(Number(e.target.value))}
          className="col-start-2 row-start-2 h-11 w-full min-w-0 accent-accent-fg"
        />
        <button
          type="button"
          className={cn(stepButton, "col-start-3 row-start-2")}
          aria-label={`${label}: ${increaseLabel}`}
          disabled={disabled || value >= top}
          onClick={() => set(value + step)}
        >
          <PlusIcon />
        </button>
        <input
          type="text"
          inputMode={decimalsOf(step) > 0 ? "decimal" : "numeric"}
          aria-label={inputLabel ?? `${label} (${written(min)}–${written(top)})`}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          value={draft ?? written(value)}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
          className="col-start-1 col-end-4 row-start-1 h-11 w-16 justify-self-end rounded-control bg-surface px-2 text-center text-body text-ink tnum ring-1 ring-hairline @min-[20rem]:col-start-4 @min-[20rem]:col-end-5 @min-[20rem]:row-start-2"
        />
      </div>
    </div>
  );
}
