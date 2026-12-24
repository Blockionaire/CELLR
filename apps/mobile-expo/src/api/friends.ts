import type {
  FoundPerson,
  FriendsView,
  FriendView,
  Recommend,
  RecommendationsView,
  SaveSharing,
  SharingView,
} from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * FRIENDS, SHARING AND RECOMMENDATIONS, through the routes the web's Friends uses
 * (apps/web/src/app/api/v1/{friends,sharing,recommendations}/** and me/handle), with the bearer token. The server and
 * its database decide who may see what: a friend's page holds only what that friend shares with me.
 *
 * What a repeat of each write does, which is what the screens say after a lost answer:
 * - `POST /friends { userId }`: asks, or accepts when they had asked me; a second time answers `already`.
 * - `POST /friends/requests/:id { accept }`: once answered (or withdrawn), a repeat is 404.
 * - `DELETE /friends/:userId`: unfriend or withdraw; a repeat is the same `ok`.
 * - `PUT /me/handle`, `PUT /sharing`: the same values twice are the same result.
 * - `POST /recommendations`: with the same `key`, once per friend, on a server that knows the key (migration 0086).
 *   Before that every send is a new recommendation. The app cannot see which it talks to, so its warning stays.
 * - `POST /recommendations/seen` and `/:id/save`: the same twice (a wine already on the wishlist is fine).
 * - `DELETE /recommendations/:id`: a repeat is 404.
 */

const read = (signal?: AbortSignal) => (signal ? { signal } : undefined);

/** `GET /api/v1/friends`. */
export const fetchFriends = (api: ApiClient, signal?: AbortSignal): Promise<FriendsView> =>
  api.get<FriendsView>("/friends", read(signal));

/** `GET /api/v1/friends/:userId`: 404 when we are not friends (any more). */
export const fetchFriend = (
  api: ApiClient,
  friendId: string,
  signal?: AbortSignal,
): Promise<FriendView> =>
  api.get<FriendView>(`/friends/${encodeURIComponent(friendId)}`, read(signal));

/** `GET /api/v1/friends/search?q=`: one person by their exact account name or friend code, or nobody. */
export const findPerson = (
  api: ApiClient,
  q: string,
  signal?: AbortSignal,
): Promise<{ person: FoundPerson | null }> =>
  api.get<{ person: FoundPerson | null }>(
    `/friends/search?q=${encodeURIComponent(q)}`,
    read(signal),
  );

export type RequestResult = { result: "sent" | "accepted" | "already" };

/** `POST /api/v1/friends { userId }`. */
export const sendRequest = (
  api: ApiClient,
  userId: string,
  options?: RequestOptions,
): Promise<RequestResult> => api.post<RequestResult>("/friends", { userId }, options);

/** `POST /api/v1/friends/requests/:id { accept }`. */
export const respondToRequest = (
  api: ApiClient,
  friendshipId: string,
  accept: boolean,
  options?: RequestOptions,
): Promise<{ ok: true }> =>
  api.post<{ ok: true }>(
    `/friends/requests/${encodeURIComponent(friendshipId)}`,
    { accept },
    options,
  );

/** `DELETE /api/v1/friends/:userId`: remove a friend, or withdraw my request. */
export const removeFriend = (
  api: ApiClient,
  userId: string,
  options?: RequestOptions,
): Promise<{ ok: true }> =>
  api.delete<{ ok: true }>(`/friends/${encodeURIComponent(userId)}`, options);

/** `PUT /api/v1/me/handle { handle }`: 409 when someone else has it. */
export const setHandle = (
  api: ApiClient,
  handle: string,
  options?: RequestOptions,
): Promise<{ handle: string }> => api.put<{ handle: string }>("/me/handle", { handle }, options);

/** `GET /api/v1/sharing`. */
export const fetchSharing = (api: ApiClient, signal?: AbortSignal): Promise<SharingView> =>
  api.get<SharingView>("/sharing", read(signal));

/** `PUT /api/v1/sharing`: answers what is saved now. */
export const saveSharing = (
  api: ApiClient,
  input: SaveSharing,
  options?: RequestOptions,
): Promise<SharingView> => api.put<SharingView>("/sharing", input, options);

/** `GET /api/v1/recommendations`: from people who are still my friends, newest first. */
export const fetchRecommendations = (
  api: ApiClient,
  signal?: AbortSignal,
): Promise<RecommendationsView> => api.get<RecommendationsView>("/recommendations", read(signal));

/** `POST /api/v1/recommendations` (`RecommendSchema`'s output): one of my wines to one or more friends. */
export const recommendWine = (
  api: ApiClient,
  input: Recommend,
  options?: RequestOptions,
): Promise<{ sent: number }> => api.post<{ sent: number }>("/recommendations", input, options);

/** `POST /api/v1/recommendations/seen`: I have looked at them. */
export const markRecommendationsSeen = (
  api: ApiClient,
  options?: RequestOptions,
): Promise<{ ok: true }> => api.post<{ ok: true }>("/recommendations/seen", {}, options);

/** `POST /api/v1/recommendations/:id/save`: onto the wishlist of my active household. */
export const saveRecommendation = (
  api: ApiClient,
  id: string,
  options?: RequestOptions,
): Promise<{ ok: true }> =>
  api.post<{ ok: true }>(`/recommendations/${encodeURIComponent(id)}/save`, {}, options);

/** `DELETE /api/v1/recommendations/:id`: dismiss it. */
export const dismissRecommendation = (
  api: ApiClient,
  id: string,
  options?: RequestOptions,
): Promise<{ ok: true }> =>
  api.delete<{ ok: true }>(`/recommendations/${encodeURIComponent(id)}`, options);
