import type { HomeView, RemindersView } from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * HOME (WP7): the two reads the web's Home page makes (apps/web/src/app/(app)/page.tsx), through the same /api/v1
 * routes with the bearer token. Both answer for the active household (the server reads it from the profile); their
 * keys are `homeKey` and `remindersKey` (keys.ts), and a bottle changing refreshes both (AFTER_BOTTLE_CHANGE).
 * `GET /home` makes no AI call (server/cellar/service.ts, `home`).
 */

/** `GET /api/v1/home`: the cellar at a glance: totals, space, what to open, what was added and opened lately. */
export const fetchHome = (api: ApiClient, signal?: AbortSignal): Promise<HomeView> =>
  api.get<HomeView>("/home", signal ? { signal } : undefined);

/** `GET /api/v1/reminders`: bottles kept for a day that is coming up, or that just passed. */
export const fetchReminders = (api: ApiClient, signal?: AbortSignal): Promise<RemindersView> =>
  api.get<RemindersView>("/reminders", signal ? { signal } : undefined);
