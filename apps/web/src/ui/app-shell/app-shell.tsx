import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { BootSplash } from "../boot-splash";
import { BottomNav } from "./bottom-nav";
import { Rail } from "./rail";

/**
 * The frame around every signed-in screen: bottom bar on phones, left rail on desktop.
 * Content gets a calm column; wide screens use the extra space for two-pane layouts, not stretched cards.
 */
export async function AppShell({ children }: { children: ReactNode }) {
  const t = await getTranslations("common");
  return (
    <div className="min-h-dvh lg:pl-60">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface focus:px-4 focus:py-2 focus:text-ink focus:shadow-raised"
      >
        {t("skipToContent")}
      </a>
      <Rail />
      <main
        id="main"
        // A phone on its side has the notch or the camera on the left or the right: the column keeps its own margin
        // and never less than the device asks for (upright, and on a desktop, the insets are 0 and nothing changes).
        className="mx-auto w-full max-w-[1200px] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-safe pb-[calc(var(--nav-height)+env(safe-area-inset-bottom)+32px)] md:pl-[max(2rem,env(safe-area-inset-left))] md:pr-[max(2rem,env(safe-area-inset-right))] lg:pb-16"
      >
        {children}
      </main>
      <BottomNav />
      {/* Opening the home-screen app: the launch screen dissolves into this frame instead of cutting to it. */}
      <BootSplash mode="handoff" />
    </div>
  );
}
