"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useSyncExternalStore } from "react";
import { cn } from "../cn";
import { AlertIcon } from "../icons";

function subscribe(changed: () => void) {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
}

/**
 * Is the connection gone while the app is open? The browser's own "offline" is trusted; its "online" is no proof of
 * a working connection, so this only ever claims the first. The scanner has its own, fuller notice (what happens to
 * photos taken meanwhile), so the shell's notice stays away there.
 */
export function useOffline(): boolean {
  const pathname = usePathname();
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  return !online && !pathname.startsWith("/scan");
}

/**
 * One line that says the connection is gone. Until Redesign 2.0 phase 2b nothing did: the page stayed as it was, and
 * the first sign was a tap that led to the offline page or a change that failed. It is part of the navigation (a
 * strip on top of the tab bar, a line at the foot of the rail), so it covers nothing: on a phone the bar grows by the
 * strip's height (see `html[data-offline]` in globals.css), and everything that stands on the bar moves up with it.
 * Nothing is cached or queued because of it.
 *
 * The region is always in the page, empty: a screen reader announces text that appears in a live region, not a
 * live region that appears.
 */
export function ConnectionNotice({ offline, className }: { offline: boolean; className?: string }) {
  const t = useTranslations("offline");
  return (
    <div role="status" data-testid="connection-notice">
      {offline && (
        <p
          className={cn(
            "flex items-center justify-center gap-1.5 bg-raised px-4 text-caption font-medium text-ink",
            className,
          )}
        >
          <AlertIcon size={14} className="shrink-0" />
          <span className="truncate">{t("notice")}</span>
        </p>
      )}
    </div>
  );
}

/** Tells the stylesheet, so the tab bar's height (and all that stands on it) follows. Only one caller: the bar. */
export function useOfflineAttribute(offline: boolean) {
  useEffect(() => {
    const root = document.documentElement;
    if (offline) root.setAttribute("data-offline", "");
    else root.removeAttribute("data-offline");
    return () => root.removeAttribute("data-offline");
  }, [offline]);
}
