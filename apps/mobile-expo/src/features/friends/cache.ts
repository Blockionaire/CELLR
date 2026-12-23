import type { QueryClient } from "@tanstack/react-query";
import { friendKey, type UserKind } from "../../api/keys";

/**
 * WHAT A WRITE MAKES OUT OF DATE in the friends area. Plain functions over the query cache, so that residue.test.ts
 * runs exactly these. All of these answers belong to the person, not to a household, live in memory only, and go at
 * sign-out with everything else (api/query-cache.ts, `createQueryCacheCleaner`).
 */

/** After a request, an answer or my account name: the lists; an accepted friend may bring recommendations back. */
export const LISTS = ["friends", "recommendations"] as const satisfies readonly UserKind[];
/** After removing a friend: the picks they were in are gone too, on the server. */
export const AFTER_REMOVAL = [...LISTS, "sharing"] as const satisfies readonly UserKind[];

/** Fetches these answers again. What is on its way is cancelled first: it may be from before the write. */
export async function refreshFriends(
  client: QueryClient,
  userId: string,
  kinds: readonly UserKind[] = LISTS,
): Promise<void> {
  const groups = kinds.map((kind) => ({ queryKey: [kind, userId] }));
  await Promise.all(groups.map((filters) => client.cancelQueries(filters)));
  await Promise.all(groups.map((filters) => client.invalidateQueries(filters)));
}

/**
 * After a recommendation was saved: the recommendations, and the wishlist it went to. The wishlist's own kind is not
 * in this app yet; by the rule of api/keys.ts it will be `["wishlist", userId, …]`, so what is cached under that is
 * marked old. Nothing happens while there is none.
 */
export async function refreshAfterSave(client: QueryClient, userId: string): Promise<void> {
  await Promise.all([
    refreshFriends(client, userId, ["recommendations"]),
    client.invalidateQueries({ queryKey: ["wishlist", userId] }),
  ]);
}

/** What a friend shared is dropped at once when we are no longer friends: it is theirs, and not shown again. */
export async function forgetFriend(
  client: QueryClient,
  userId: string,
  friendId: string,
): Promise<void> {
  const filters = { queryKey: friendKey(userId, friendId) };
  await client.cancelQueries(filters);
  client.removeQueries(filters);
}
