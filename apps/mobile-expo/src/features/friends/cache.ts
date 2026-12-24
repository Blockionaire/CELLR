import {
  SHARE_ITEMS,
  type BlocksView,
  type FriendsView,
  type FriendView,
  type PersonCard,
  type RecommendationsView,
  type SharingView,
} from "@cellr/domain";
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { ApiError, type ApiClient } from "../../api/client";
import { fetchFriend, removeFriend } from "../../api/friends";
import {
  blocksKey,
  friendKey,
  friendsKey,
  recommendationsKey,
  sharingKey,
  type UserKind,
} from "../../api/keys";
import { blockPerson, fetchBlocks, SafetyNotReadyError, unblockPerson } from "../../api/safety";
import { mayHaveHappened } from "../../api/write-runner";
import { noLongerFriends } from "./model";

/**
 * WHAT A WRITE MAKES OUT OF DATE in the friends area. Plain functions over the query cache, so that residue.test.ts
 * runs exactly these. All of these answers belong to the person, not to a household, live in memory only, and go at
 * sign-out with everything else (api/query-cache.ts, `createQueryCacheCleaner`).
 */

/** After a request, an answer or my account name: the lists; an accepted friend may bring recommendations back. */
export const LISTS = ["friends", "recommendations"] as const satisfies readonly UserKind[];
/** After removing a friend: the picks they were in are gone too, on the server. */
export const AFTER_REMOVAL = [...LISTS, "sharing"] as const satisfies readonly UserKind[];
/** After blocking someone: all of that, and whom I block. */
export const AFTER_BLOCK = [...AFTER_REMOVAL, "blocks"] as const satisfies readonly UserKind[];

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
 * After a recommendation was saved: the recommendations, and the wishlist it went to (`["wishlist", userId, …]`,
 * api/keys.ts).
 */
export async function refreshAfterSave(client: QueryClient, userId: string): Promise<void> {
  await Promise.all([
    refreshFriends(client, userId, ["recommendations"]),
    client.invalidateQueries({ queryKey: ["wishlist", userId] }),
  ]);
}

/**
 * EVICTION: what belongs to someone who is no friend (any more) is taken out of the answers held here, before anything
 * is asked of the server again, so that it does not depend on a refresh that may fail. Their page, their entry in the
 * lists, what they recommended, and them in my picks. What is on its way is cancelled first: it may be from before,
 * and a cancelled request puts back what it started from.
 */
export async function evictFriend(
  client: QueryClient,
  userId: string,
  friendId: string,
): Promise<void> {
  await client.cancelQueries({ queryKey: friendKey(userId, friendId) });
  dropPage(client, userId, friendId);
  await evictFromLists(client, userId, friendId);
}

/** Their page goes, also while a screen shows it: that screen then has nothing to show until it reads again. */
function dropPage(client: QueryClient, userId: string, friendId: string): void {
  const query = client.getQueryCache().find({ queryKey: friendKey(userId, friendId), exact: true });
  if (!query) return;
  if (query.getObserversCount() === 0 && query.state.fetchStatus === "idle")
    client.getQueryCache().remove(query);
  else query.setState({ data: undefined, dataUpdatedAt: 0, status: "pending", error: null });
}

async function evictFromLists(
  client: QueryClient,
  userId: string,
  friendId: string,
): Promise<void> {
  await Promise.all(
    AFTER_REMOVAL.map((kind) => client.cancelQueries({ queryKey: [kind, userId] })),
  );
  const others = <P extends { userId: string }>(list: P[]) =>
    list.filter((person) => person.userId !== friendId);
  client.setQueryData<FriendsView>(friendsKey(userId), (view) =>
    view
      ? {
          ...view,
          friends: others(view.friends),
          incoming: others(view.incoming),
          outgoing: others(view.outgoing),
        }
      : undefined,
  );
  client.setQueryData<RecommendationsView>(recommendationsKey(userId), (view) => {
    if (!view) return undefined;
    const items = view.items.filter((r) => r.from.userId !== friendId);
    return { ...view, items, unseen: items.filter((r) => r.seenAt === null).length };
  });
  client.setQueryData<SharingView>(sharingKey(userId), (view) => {
    if (!view) return undefined;
    const picks = { ...view.picks };
    for (const item of SHARE_ITEMS) picks[item] = picks[item].filter((id) => id !== friendId);
    return { ...view, picks };
  });
}

/**
 * Removes a friend (or withdraws my request) and evicts them as part of the same write: the moment the server said
 * yes, whether or not a screen is still there to hear it. The API client refuses the answer of a session that ended,
 * so nothing here touches the next person's answers.
 */
export async function removeAndEvict(
  api: ApiClient,
  client: QueryClient,
  userId: string,
  friendId: string,
): Promise<{ ok: true }> {
  const done = await removeFriend(api, friendId);
  await evictFriend(client, userId, friendId);
  return done;
}

/**
 * Blocks someone and evicts them as part of the same write, as `removeAndEvict` does: a block ends the friendship, a
 * request, the picks and the recommendations between the two. They then stand in the list of people I block, which is
 * also what hides someone found by search (find-card.tsx).
 *
 * When no answer came, or "not there", the server's own list is read before anything is concluded: with them in it,
 * the block is there. Every request is of the person who blocks (`generation`): once someone else signed in, nothing
 * more is asked and nothing is touched.
 */
export async function blockAndEvict(
  api: ApiClient,
  client: QueryClient,
  userId: string,
  person: PersonCard,
): Promise<{ ok: true }> {
  const session = { generation: api.generation() };
  try {
    await blockPerson(api, person.userId, session);
  } catch (error) {
    const unsure =
      mayHaveHappened(error) || (error instanceof ApiError && error.code === "NOT_FOUND");
    const now = unsure ? await fetchBlocks(api, session).catch(() => null) : null;
    if (now?.ready === false) throw new SafetyNotReadyError();
    if (!now?.people.some((p) => p.userId === person.userId)) throw error;
  }
  await evictFriend(client, userId, person.userId);
  await changeBlocked(client, userId, (people) => [
    {
      userId: person.userId,
      handle: person.handle,
      displayName: person.displayName,
      friendCode: null,
      blockedAt: new Date().toISOString(),
    },
    ...people.filter((p) => p.userId !== person.userId),
  ]);
  return { ok: true };
}

/** Lifts my block and takes them off the list. Nothing else comes back: the friendship ended with the block. */
export async function unblockAndForget(
  api: ApiClient,
  client: QueryClient,
  userId: string,
  otherId: string,
): Promise<{ ok: true }> {
  const done = await unblockPerson(api, otherId);
  await changeBlocked(client, userId, (people) => people.filter((p) => p.userId !== otherId));
  return done;
}

async function changeBlocked(
  client: QueryClient,
  userId: string,
  change: (people: BlocksView["people"]) => BlocksView["people"],
): Promise<void> {
  await client.cancelQueries({ queryKey: blocksKey(userId) });
  client.setQueryData<BlocksView>(blocksKey(userId), (view) => ({
    ready: true,
    people: change(view?.people ?? []),
  }));
}

/**
 * Reads a friend's page. When the server refuses it (they removed me, or left CELLR), what an earlier answer held goes
 * at once and the lists are fetched again; the refusal itself is the screen's to show.
 */
export async function readFriend(
  api: ApiClient,
  client: QueryClient,
  userId: string,
  friendId: string,
  signal?: AbortSignal,
): Promise<FriendView> {
  try {
    return await fetchFriend(api, friendId, signal);
  } catch (error) {
    if (noLongerFriends(error)) {
      dropPage(client, userId, friendId); // not cancelled: this read is the one on its way
      await evictFromLists(client, userId, friendId);
      void refreshFriends(client, userId, AFTER_REMOVAL).catch(() => undefined);
    }
    throw error;
  }
}

/**
 * THE VISITS TO A FRIEND'S PAGE. An answer counts for the visit its request began in, and the app going to the
 * background ends a visit. So reads on their way are cancelled then, and once more on the way back, which also takes
 * one that began in between. The mark returned is when the answer still here had come (0: none): model.ts,
 * `readThisVisit`, shows nothing with that mark.
 */
export function leaveVisit(client: QueryClient, userId: string, friendId: string): number {
  const queryKey = friendKey(userId, friendId);
  void client.cancelQueries({ queryKey, exact: true });
  return client.getQueryState(queryKey)?.dataUpdatedAt ?? 0;
}

/** Back in the app: a new visit, with a read of its own as long as a screen shows the page. */
export function startVisit(client: QueryClient, userId: string, friendId: string): number {
  const queryKey = friendKey(userId, friendId);
  const cancelled = client.cancelQueries({ queryKey, exact: true });
  void cancelled.then(() => client.refetchQueries({ queryKey, exact: true, type: "active" }));
  return client.getQueryState(queryKey)?.dataUpdatedAt ?? 0;
}

/**
 * How a friend's page is asked for: again every time it opens, and nothing is kept once it closed. The screen uses
 * this (hooks.ts), and cache.test.ts runs it.
 */
export const friendQuery = (
  api: ApiClient,
  client: QueryClient,
  userId: string,
  friendId: string,
) =>
  queryOptions({
    queryKey: friendKey(userId, friendId),
    queryFn: ({ signal }) => readFriend(api, client, userId, friendId, signal),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });
