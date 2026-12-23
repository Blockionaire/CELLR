import type {
  FriendEntry,
  FriendsView,
  FriendView,
  RecommendationsView,
  SharingView,
} from "@cellr/domain";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ApiClient } from "../../api/client";
import {
  fetchFriend,
  fetchFriends,
  fetchRecommendations,
  fetchSharing,
  markRecommendationsSeen,
  respondToRequest,
} from "../../api/friends";
import { friendKey, friendsKey, recommendationsKey, sharingKey } from "../../api/keys";
import type { WriteState } from "../../api/write-runner";
import { useText } from "../account/hooks";
import { refreshFriends } from "./cache";
import { createFriendWriter, goneIsDone, type FriendWriter } from "./writes";

/** Who the friends area is for: every answer is the person's own, whatever household is active. */
export interface FriendScope {
  api: ApiClient;
  userId: string;
}

/** `GET /friends`. `on` is the build's switch where a screen outside this area asks (Home, Profile, a wine). */
export const useFriends = (scope: FriendScope, on = true): UseQueryResult<FriendsView> =>
  useQuery({
    queryKey: friendsKey(scope.userId),
    queryFn: ({ signal }) => fetchFriends(scope.api, signal),
    enabled: on,
  });

/** `GET /recommendations`. */
export const useRecommendations = (
  scope: FriendScope,
  on = true,
): UseQueryResult<RecommendationsView> =>
  useQuery({
    queryKey: recommendationsKey(scope.userId),
    queryFn: ({ signal }) => fetchRecommendations(scope.api, signal),
    enabled: on,
  });

/** `GET /sharing`. */
export const useSharing = (scope: FriendScope): UseQueryResult<SharingView> =>
  useQuery({
    queryKey: sharingKey(scope.userId),
    queryFn: ({ signal }) => fetchSharing(scope.api, signal),
  });

/** `GET /friends/:id`: asked again every time the page opens, because what they share can change at any moment. */
export const useFriend = (scope: FriendScope, friendId: string): UseQueryResult<FriendView> =>
  useQuery({
    queryKey: friendKey(scope.userId, friendId),
    queryFn: ({ signal }) => fetchFriend(scope.api, friendId, signal),
    staleTime: 0,
  });

export interface FriendWrite<R> {
  state: WriteState<R>;
  busy: boolean;
  /** What the last write was about: the row that shows its spinner or its error. */
  target: string | null;
  run: FriendWriter<R>["run"];
  reset: () => void;
}

/** A write of this area (writes.ts), held in the screen's state. `refresh` belongs to the screen's person. */
export function useFriendWrite<R>(refresh: () => Promise<void>): FriendWrite<R> {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const writer = useRef<FriendWriter<R> | null>(null);
  const [state, setState] = useState<WriteState<R>>({ status: "idle" });
  const [target, setTarget] = useState<string | null>(null);
  const run: FriendWriter<R>["run"] = async (to, send, settled) => {
    writer.current ??= createFriendWriter<R>({
      refresh,
      current: () => mounted.current,
      onChange: (next) => {
        if (mounted.current) setState(next);
      },
    });
    if (writer.current.busy()) return { status: "refused" };
    setTarget(to);
    return writer.current.run(to, send, settled);
  };
  const reset = () => writer.current?.reset();
  return { state, busy: state.status === "pending", target, run, reset };
}

/** Answering a request, on the friends screen and on Home: the write, and what it came to in words. */
export function useRespond(scope: FriendScope) {
  const t = useText();
  const client = useQueryClient();
  const write = useFriendWrite<"answered" | "settled">(() => refreshFriends(client, scope.userId));
  const [said, setSaid] = useState<string | null>(null);
  const respond = async (request: Pick<FriendEntry, "friendshipId">, accept: boolean) => {
    setSaid(null);
    const outcome = await write.run(
      `${request.friendshipId}:${accept ? "accept" : "decline"}`,
      () =>
        respondToRequest(scope.api, request.friendshipId, accept).then(() => "answered" as const),
      // A repeat answered 404 after a lost answer: it was answered (by that try), or withdrawn. The lists tell.
      goneIsDone("settled" as const),
    );
    if (outcome.status !== "done") return;
    setSaid(
      outcome.result === "settled"
        ? t("mobile.friends.answered")
        : accept
          ? t("friends.nowFriends")
          : t("friends.declined"),
    );
  };
  return { write, said, respond };
}

/**
 * Looking at the recommendations is what makes them seen (as on the web): told to the server once for each number of
 * new ones, quietly. When it fails they stay new, and the next visit tells it again.
 */
export function useMarkSeen(scope: FriendScope, unseen: number): void {
  const client = useQueryClient();
  const { api, userId } = scope;
  useEffect(() => {
    if (unseen === 0) return;
    let current = true;
    const writer = createFriendWriter({
      refresh: () => refreshFriends(client, userId, ["recommendations"]),
      current: () => current,
    });
    void writer.run("seen", () => markRecommendationsSeen(api));
    return () => {
      current = false;
    };
  }, [api, client, userId, unseen]);
}
