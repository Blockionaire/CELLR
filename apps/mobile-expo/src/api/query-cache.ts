import type { Me } from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import type { Cleaner } from "../auth/session";
import { AFTER_BOTTLE_CHANGE, isHouseholdKind, meKey, type HouseholdKind } from "./keys";

/**
 * The one cache of API answers. It lives in memory only, and nothing in it outlives a wipe: the cleaner below is run by
 * the session manager on sign-out and whenever a session ends by itself. What of the cellar is kept on the phone for a
 * start without internet is the saved copy's (offline/saved-copy.ts), which reads and fills this cache.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The API client has renewed and retried a 401 itself; a second layer of retries only hides the outcome.
      retry: false,
      staleTime: 30_000,
      // Whether there is a connection is offline/connection.ts's to say. A question that waits for one would never fail,
      // and a page that never fails neither shows its saved copy nor says that it has none.
      networkMode: "always",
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
 *
 * `known` puts in the cache what the write's own answer said, for when fetching again fails. Between the two: a
 * cancelled fetch puts back what was there when it started.
 */
export async function refreshAfterChange(
  client: QueryClient,
  userId: string,
  known?: () => void,
): Promise<void> {
  const groups = AFTER_BOTTLE_CHANGE.map((kind) => ({ queryKey: [kind, userId] }));
  await Promise.all(groups.map((filters) => client.cancelQueries(filters)));
  known?.();
  await Promise.all(groups.map((filters) => client.invalidateQueries(filters)));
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

/**
 * Whether this person is still in this household here, as the last `GET /me` said: for a write that may finish after
 * its screen went away, but must not leave for another household. A sign-out empties the cache, so it says no then.
 */
export const stillInHousehold = (
  client: QueryClient,
  userId: string,
  householdId: string | null,
): boolean =>
  householdId !== null && client.getQueryData<Me>(meKey(userId))?.activeHouseholdId === householdId;

/**
 * After a write that changes only some kinds of answers (a wish, the taste preferences): those are fetched again, in
 * the same order as `refreshAfterChange` and for the same reason: cancelled first, then invalidated.
 */
export async function refreshKinds(
  client: QueryClient,
  userId: string,
  kinds: readonly HouseholdKind[],
): Promise<void> {
  const groups = kinds.map((kind) => ({ queryKey: [kind, userId] }));
  await Promise.all(groups.map((filters) => client.cancelQueries(filters)));
  await Promise.all(groups.map((filters) => client.invalidateQueries(filters)));
}
