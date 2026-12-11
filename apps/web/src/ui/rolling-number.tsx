"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "./cn";

interface RollingNumberProps {
  /** The real value. The digits roll to it whenever it changes. */
  value: number;
  /** How the number is written: `(n) => euro.format(n)`. Defaults to the locale's grouping. */
  format?: (value: number) => string;
  /** BCP 47 locale for the default format ("nl-NL"). */
  locale?: string;
  /**
   * Roll up from zeros the first time the number scrolls into view. For the one figure a screen leads with, not for
   * every number on it. Off by default: a number that is simply there needs no entrance.
   */
  rollIn?: boolean;
  className?: string;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * Design System 2.0: a number whose digits roll to their new value when it CHANGES (a filter applied, a bottle
 * added). It always shows a real value and ends exactly on it; it never counts for show.
 *
 * - A screen reader gets the finished value once, as text; the rolling digits are hidden from it.
 * - Each digit keeps its own natural width (proportional figures), so a large number is not spaced like a table.
 * - Transform only. Reduced motion: the global rule takes the duration to nothing, so the value simply changes.
 * - No runtime `<style>`: the strip is moved with an inline transform, which the Content Security Policy allows.
 */
export function RollingNumber({
  value,
  format,
  locale,
  rollIn = false,
  className,
}: RollingNumberProps) {
  const text = format ? format(value) : new Intl.NumberFormat(locale).format(value);
  const root = useRef<HTMLSpanElement>(null);
  // Before it has been seen, a rolling-in number stands at zeros (same width, so nothing moves around it).
  const [seen, setSeen] = useState(!rollIn);
  useEffect(() => {
    if (seen) return;
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          watcher.disconnect();
        }
      },
      { threshold: 0.6 },
    );
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [seen]);

  const chars = [...text];
  return (
    <span ref={root} className={cn("inline-flex whitespace-nowrap", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="inline-flex">
        {chars.map((ch, i) => {
          // keyed from the right: the ones stay the ones when the number grows a digit
          const key = chars.length - i;
          return /\d/.test(ch) ? (
            <Digit key={key} digit={seen ? Number(ch) : 0} />
          ) : (
            <span key={`${key}${ch}`}>{ch}</span>
          );
        })}
      </span>
    </span>
  );
}

function Digit({ digit }: { digit: number }) {
  return (
    <span className="relative block overflow-clip">
      {/* sizes the column: as wide and as tall as this digit */}
      <span className="invisible">{digit}</span>
      <span
        className="absolute left-0 top-0 flex h-[1000%] w-full flex-col transition-transform duration-slow ease-cellr"
        style={{ transform: `translateY(-${digit * 10}%)` }}
      >
        {DIGITS.map((d) => (
          <span key={d} className="block h-[10%] text-center">
            {d}
          </span>
        ))}
      </span>
    </span>
  );
}
