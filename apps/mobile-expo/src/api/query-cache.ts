import { QueryClient } from "@tanstack/react-query";
import type { Cleaner } from "../auth/session";
import { HOUSEHOLD_KINDS } from "./cellar";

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
 * After the active household changed: drops what was cached for the person's other households before the new one
 * is shown (contract §3.7). Keys are `[kind, userId, householdId]` (api/cellar.ts).
 */
export function dropOtherHouseholds(
  client: QueryClient,
  userId: string,
  householdId: string,
): void {
  client.removeQueries({
    predicate: (query) => {
      const [kind, owner, household] = query.queryKey;
      return (
        typeof kind === "string" &&
        HOUSEHOLD_KINDS.includes(kind) &&
        owner === userId &&
        household !== householdId
      );
    },
  });
}
