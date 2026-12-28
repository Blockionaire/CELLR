import { createContext, useContext } from "react";

/**
 * How high the tab bar stands over the page, from the bottom of the screen (the home indicator included): the pages of
 * the tabs run on under its frosted glass, as on the web, so each leaves this much room at its end. 0 outside the tabs,
 * and inside `AboveTabBar` (ui/tab-bar.tsx), whose page already ends above the bar. `Screen` (ui/screen.tsx) does it
 * for every page made of it; a page with a list of its own asks `useTabBarSpace`.
 */
export const TabBarSpace = createContext(0);
export const useTabBarSpace = (): number => useContext(TabBarSpace);

type Padded = { padding?: unknown; paddingVertical?: unknown; paddingBottom?: unknown };

/** The padding a page needs at its end to keep what it had there above `space`. */
export function clearOf(
  style: object | null | undefined,
  space: number,
): { paddingBottom: number } {
  const padded = (style ?? {}) as Padded;
  const own = padded.paddingBottom ?? padded.paddingVertical ?? padded.padding;
  return { paddingBottom: (typeof own === "number" ? own : 0) + space };
}
