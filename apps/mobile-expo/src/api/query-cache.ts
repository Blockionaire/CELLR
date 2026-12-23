import { QueryClient } from "@tanstack/react-query";
import type { Cleaner } from "../auth/session";
import { AFTER_BOTTLE_CHANGE, isHouseholdKind } from "./keys";

/**
 * The one cache of API answers. It lives in memory only (nothing is persisted to disk), and nothing in it outlives
 * a wipe: the cleaner below is run by the session manager on sign-out and whenever a session ends by itself.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The API client has renewed and retried a 401 itself; a second layer of retries only hides the outcome.
      retry: false,
      staleTime: 30_000,
    },
  },
});

/** Forgets every cached answer, and stops the requests that would still bring one in. */
export function createQueryCacheCleaner(client: QueryClient): Cleaner {
  return async () => {
    await client.cancelQueries();
    client.clear();
  };
}

/**
 * After a bottle was saved or placed: every answer that makes out of date (keys.ts, AFTER_BOTTLE_CHANGE: the
 * cellar, the places, Home, …) is fetched again. An answer already on its way may predate the change, and
 * `invalidateQueries` alone hands that one out as the refetch when nothing is cached yet (query-core 5.104
 * `Query.fetch` reuses an in-flight fetch without data, `cancelRefetch` or not), so it is cancelled first. Every
 * group is cancelled before any is fetched again: `invalidateQueries` waits for its refetch, and an old answer of
 * another group must not land as current while that one is slow.
 */
export async function refreshAfterChange(client: QueryClient, userId: string): Promise<void> {
  const groups = AFTER_BOTTLE_CHANGE.map((kind) => ({ queryKey: [kind, userId] }));
  await Promise.all(groups.map((filters) => client.cancelQueries(filters)));
  await Promise.all(groups.map((filters) => client.invalidateQueries(filters)));
}

/**
 * The session changed under the screen (the server refused the person a request was made for, H5, or the strict
 * `PATCH /me` its `userId`): what was kept for `userId` is dropped (every key starts with the person, api/keys.ts),
 * and `GET /me` is read again for whoever is signed in. For a refusal of the person header the runtime does more
 * (auth/person-recovery.ts): the scan goes, and the verified person's `GET /me` is started over for every screen.
 */
export function forgetPerson(client: QueryClient, userId: string | null): void {
  if (userId !== null) client.removeQueries({ predicate: (query) => query.queryKey[1] === userId });
  void client.invalidateQueries({ queryKey: ["me"] }).catch(() => undefined);
}

/**
 * After the active household changed: drops what was cached for the person's other households before the new one
 * is shown (contract §3.7). Keys are `[kind, userId, householdId, …]` (api/keys.ts).
 */
export function dropOtherHouseholds(
  client: QueryClient,
  userId: string,
  householdId: string,
): void {
  client.removeQueries({
    predicate: (query) => {
      const [kind, owner, household] = query.queryKey;
      return isHouseholdKind(kind) && owner === userId && household !== householdId;
    },
  });
}
