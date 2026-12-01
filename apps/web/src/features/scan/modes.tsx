"use client";

import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import { useId, useRef, type KeyboardEvent } from "react";
import { cn } from "@/ui/cn";
import { spring } from "@/ui/motion";

/**
 * The ways to scan, chosen before the photo (Scanner 2.0):
 * - "single": one wine; how many bottles of it is said on the review (one reading, whatever the number);
 * - "batch": Bulk Scan, a photo per wine, each read once and reviewed on its own in the batch workspace.
 *
 * "Same wine" was a mode of its own until Scanner 2.0: it only made the quantity start at 2. The quantity is on every
 * review, so the mode is gone and nothing else changed. The id `batch` is kept (analytics, tests and the queue use
 * it); people read "Bulk".
 *
 * Smart Scan (Mega Sprint B) is a mode of the domain (`SCAN_MODES` in @cellr/domain) with an entitlement of its own,
 * and deliberately NOT in this list: a mode is offered here only once it works. Adding it is one entry below, its
 * icon, its two strings and its stage in scan-screen.tsx.
 */
export const SCAN_MODES = ["single", "batch"] as const;
export type ScanMode = (typeof SCAN_MODES)[number];

/**
 * A compact, thumb-sized switch beside the title: the scanner opens ready to shoot, the switch never stands between
 * the person and the shutter. Arrow keys move. `locked`: a mode this household may not use yet (Premium); it is
 * shown with a small mark and choosing it asks `onLocked` instead of switching.
 */
export function ModeBar({
  value,
  onChange,
  locked = [],
  onLocked,
}: {
  value: ScanMode;
  onChange: (m: ScanMode) => void;
  locked?: readonly ScanMode[];
  onLocked?: (m: ScanMode) => void;
}) {
  const t = useTranslations("scan.modes");
  const id = useId();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const choose = (mode: ScanMode) => (locked.includes(mode) ? onLocked?.(mode) : onChange(mode));

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + SCAN_MODES.length) % SCAN_MODES.length;
    refs.current[next]?.focus();
    // a locked mode takes the focus, never the choice: Enter or Space asks about it
    if (!locked.includes(SCAN_MODES[next]!)) onChange(SCAN_MODES[next]!);
  };

  return (
    <div
      role="radiogroup"
      aria-label={t("label")}
      aria-describedby={`${id}-hint`}
      className="grid shrink-0 grid-cols-2 gap-0.5 rounded-full bg-raised p-1 ring-1 ring-hairline"
    >
      {SCAN_MODES.map((mode, index) => {
        const selected = mode === value;
        const isLocked = locked.includes(mode);
        return (
          <button
            key={mode}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-mode={mode}
            data-locked={isLocked || undefined}
            onClick={() => choose(mode)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              "relative flex min-h-11 min-w-[4.75rem] items-center justify-center gap-1.5 rounded-full px-3.5 text-small font-medium transition-colors duration-150",
              selected ? "text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {selected && (
              <motion.span
                layoutId={`${id}-pill`}
                transition={spring.snap}
                className="absolute inset-0 rounded-full bg-surface shadow-raised ring-1 ring-accent-fg/60"
              />
            )}
            <span aria-hidden="true" className={cn("relative", selected && "text-accent-fg")}>
              <ModeIcon mode={mode} />
            </span>
            <span className="relative leading-tight">{t(mode)}</span>
            {isLocked && (
              <span className="relative" data-testid="mode-locked">
                <LockIcon />
                <span className="sr-only">{t("premium")}</span>
              </span>
            )}
          </button>
        );
      })}
      {/* What the chosen mode does: said to a screen reader here, shown to the eye inside the viewfinder. */}
      <span id={`${id}-hint`} className="sr-only" aria-live="polite">
        {t(`${value}Hint`)}
      </span>
    </div>
  );
}

function LockIcon() {
  return (
    <svg
      width={12}
      height={12}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="text-bronze"
    >
      <rect x="5" y="11" width="14" height="9" rx="2.5" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function ModeIcon({ mode }: { mode: ScanMode }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {mode === "single" && (
        <path d="M11 3h2v4c1.6.8 2.5 2.2 2.5 4v9a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-9c0-1.8.9-3.2 2.5-4z" />
      )}
      {mode === "batch" && (
        <>
          <rect x="7" y="3" width="13" height="15" rx="2.5" />
          <path d="M4 7v11.5A2.5 2.5 0 0 0 6.5 21H16" />
        </>
      )}
    </svg>
  );
}
