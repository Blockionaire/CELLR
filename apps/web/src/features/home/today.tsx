"use client";

import { useLocale } from "next-intl";
import { useSyncExternalStore } from "react";
import { cn } from "@/ui/cn";

const subscribe = () => () => {};
// the day changes once a day: a stable value per day keeps the snapshot from changing between renders
const localDay = () => new Date().toDateString();
const serverDay = () => null;

/**
 * Today's date above the greeting, by the visitor's own calendar, not the server's (as the greeting follows their
 * clock). Until the local day is known the line keeps its place and stays invisible instead of flashing a wrong day.
 */
export function Today({ className }: { className?: string }) {
  const locale = useLocale();
  const day = useSyncExternalStore(subscribe, localDay, serverDay);
  const text =
    day === null
      ? " "
      : new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(
          new Date(day),
        );
  return (
    <span
      data-testid="home-today"
      className={cn(
        "block transition-opacity duration-300",
        day === null ? "opacity-0" : "opacity-100",
        className,
      )}
    >
      {text}
    </span>
  );
}
