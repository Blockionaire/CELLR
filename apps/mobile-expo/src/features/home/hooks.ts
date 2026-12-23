import type { HomeView, HouseholdSummary, Me, RemindersView } from "@cellr/domain";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fetchMe } from "../../api/cellar";
import type { ApiClient } from "../../api/client";
import { fetchHome, fetchReminders } from "../../api/home";
import { homeKey, meKey, remindersKey } from "../../api/keys";
import type { SessionManager } from "../../auth/session";
import { getRuntime } from "../../runtime";
import { useSession } from "../../ui/use-session";

/**
 * Who Home is for: the signed-in person and their active household. Its answers belong to this pair (api/keys.ts):
 * the screen is keyed by `key`, so another person or household starts it again with nothing of the one before.
 */
export interface HomeScope {
  api: ApiClient;
  userId: string;
  householdId: string | null;
  household: HouseholdSummary | null;
  displayName: string | null;
  /** `GET /me` itself (the root layout reads the same answer), for its loading and error states. */
  me: UseQueryResult<Me>;
  key: string;
  /** Where pictures come from: the API origin, and the session that hands out the token for their header. */
  pictures: { session: SessionManager; base: string };
}

export function useHomeScope(): HomeScope | null {
  const runtime = getRuntime();
  const ready = runtime.ok ? runtime.runtime : null;
  const session = useSession(ready ? ready.session : null);
  const userId = session.status === "signedIn" ? session.userId : null;
  const me = useQuery({
    queryKey: meKey(userId ?? ""),
    queryFn: ({ signal }) =>
      ready ? fetchMe(ready.api, signal) : Promise.reject(new Error("no runtime")),
    enabled: userId !== null && ready !== null,
  });
  if (!ready || !userId) return null; // the root layout's guard is about to take Home away
  const householdId = me.data?.activeHouseholdId ?? null;
  return {
    api: ready.api,
    userId,
    householdId,
    household: me.data?.households.find((h) => h.id === householdId) ?? null,
    displayName: me.data?.displayName ?? null,
    me,
    key: `${userId}:${householdId ?? "none"}`,
    pictures: { session: ready.session, base: ready.config.apiBaseUrl },
  };
}

/** `GET /home` for the active household. */
export function useHome(scope: HomeScope): UseQueryResult<HomeView> {
  return useQuery({
    queryKey: homeKey(scope.userId, scope.householdId ?? "none"),
    queryFn: ({ signal }) => fetchHome(scope.api, signal),
    enabled: scope.householdId !== null,
  });
}

/** `GET /reminders` for the active household: an extra, which Home leaves out quietly when it cannot be read. */
export function useReminders(scope: HomeScope): UseQueryResult<RemindersView> {
  return useQuery({
    queryKey: remindersKey(scope.userId, scope.householdId ?? "none"),
    queryFn: ({ signal }) => fetchReminders(scope.api, signal),
    enabled: scope.householdId !== null,
  });
}

/** The phone's clock, read again every minute: the greeting and the day follow it while Home stays open. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
