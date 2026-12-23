import type { CellarItem, HomeView, OpenedEntry, Reminder } from "@cellr/domain";

/**
 * WHAT HOME SHOWS (WP7), from `GET /home` and `GET /reminders`, by the web's own rules
 * (apps/web/src/features/home/home-screen.tsx), minus what v1 leaves out: the Sommelier's "Help me choose" (v1.1),
 * friend requests and the bottle-photo invitation (later, docs/mobile/NATIVE-APP-PLAN.md §1). Plain TypeScript, so model.test.ts checks it without a phone.
 */

/** The bottles of the "Time to open" list on the web: up to eight. */
export const TO_OPEN_MAX = 8;
/** A phone shows fewer of the newest additions than the web's shelf; "See all" leads to the cellar. */
export const RECENTLY_ADDED_MAX = 5;
/** "Opened lately": the web's three. */
export const OPENED_MAX = 3;
/** A bottle opened in the last three days that nobody has said anything about yet: ask while it is fresh. */
const FRESH_MS = 3 * 86_400_000;

export interface HomeModel {
  /** No bottle in the cellar: Home shows the way to the first one. */
  empty: boolean;
  /** Tonight's bottle and its alternatives: the server's suggestions (never one past its window), best first. */
  tonight: CellarItem[];
  /** The bottles to open, most pressing first; empty when the only one is already tonight's. */
  toOpen: CellarItem[];
  /** One of `toOpen` is past its window: said once, in words. */
  pastNote: boolean;
  /** What needs an answer or a hand now. */
  attention: {
    /** A bottle opened lately that the person has not rated: "How was it?" */
    toRate: OpenedEntry | null;
    /** Bottles kept for a day that is coming up, or that has just passed. */
    reminders: Reminder[];
    /** Bottles without a place. */
    unplaced: number;
  };
  /** Spots taken of all spots, when the household has places. */
  space: { used: number; capacity: number } | null;
  recentlyAdded: CellarItem[];
  recentlyOpened: OpenedEntry[];
  /** My ratings so far, for the way into the journal; null while there is nothing to rate or rated. */
  ratings: { wines: number; average: number | null } | null;
}

/** Home's parts from its two answers. Reminders that could not be read are left out quietly, as on the web. */
export function homeModel(home: HomeView, reminders: readonly Reminder[] | null): HomeModel {
  const empty = home.bottleCount === 0;
  const now = Date.parse(home.generatedAt);
  const toRate =
    home.recentlyOpened.find((o) => !o.rated && now - Date.parse(o.openedAt) < FRESH_MS) ?? null;
  // What to open, in the order of urgency: the pressing ones first (a wine past its window most of all), then those
  // at their best.
  const best = [
    ...home.drinkSoon,
    ...home.atPeak.filter((p) => !home.drinkSoon.some((s) => s.vintageId === p.vintageId)),
  ].slice(0, TO_OPEN_MAX);
  const tonight = empty ? [] : (home.tonight ?? []);
  // The list stands on its own unless its only bottle is already tonight's.
  const standing =
    !empty &&
    (best.length > 1 ||
      (best.length === 1 && !tonight.some((p) => p.vintageId === best[0]!.vintageId)));
  const toOpen = standing ? best : [];
  return {
    empty,
    tonight,
    toOpen,
    pastNote: toOpen.some((b) => b.drink.phase === "past"),
    attention: { toRate, reminders: [...(reminders ?? [])], unplaced: home.unplaced },
    space: home.capacity > 0 ? { used: home.used, capacity: home.capacity } : null,
    recentlyAdded: empty ? [] : home.recentlyAdded.slice(0, RECENTLY_ADDED_MAX),
    recentlyOpened: home.recentlyOpened.slice(0, OPENED_MAX),
    ratings:
      (home.myRatings?.wines ?? 0) > 0 || home.recentlyOpened.length > 0
        ? (home.myRatings ?? { wines: 0, average: null })
        : null,
  };
}

/** Whether anything needs the person now (the "Needs your attention" card shows only then). */
export const needsAttention = (model: HomeModel): boolean =>
  model.attention.toRate !== null ||
  model.attention.reminders.length > 0 ||
  model.attention.unplaced > 0;

export type PartOfDay = "Morning" | "Afternoon" | "Evening";

/** The greeting follows the phone's clock, as the web's follows the visitor's (features/account/greeting.tsx). */
export const partOfDay = (hour: number): PartOfDay =>
  hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Evening";

/** Whole days between an opening and the moment Home was put together (never negative). */
export const daysSince = (iso: string, now: number): number =>
  Math.max(0, Math.floor((now - Date.parse(iso)) / 86_400_000));
