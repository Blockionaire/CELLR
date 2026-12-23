import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import type { ApiClient } from "../../api/client";
import type { HouseholdKind } from "../../api/keys";
import { refreshKinds, stillInHousehold } from "../../api/query-cache";
import { createWrite, type WriteRunner, type WriteState } from "../../api/write-runner";
import type { AccountScope } from "../account/hooks";
import { useMounted } from "../add/hooks";

/**
 * WHAT THE WISHLIST, MY RATINGS, THE TASTE PROFILE AND INSIGHTS SHARE: one read per screen under its own key (person
 * and household, api/keys.ts), and writes through the app's one runner (api/write-runner.ts). Who they are for is the
 * Profile's scope (features/account/hooks.ts): each screen is keyed by its `key`, so another person or household
 * starts it again with nothing of the one before.
 */

/** One answer of the active household. */
export function useRead<T>(
  scope: AccountScope,
  key: (userId: string, householdId: string) => readonly unknown[],
  fetch: (api: ApiClient, signal: AbortSignal) => Promise<T>,
): UseQueryResult<T> {
  return useQuery<T>({
    queryKey: key(scope.userId, scope.householdId ?? "none"),
    queryFn: ({ signal }) => fetch(scope.api, signal),
    enabled: scope.householdId !== null,
  });
}

/**
 * Whether the household this began in is still the active one: checked right before a request leaves. Not whether the
 * screen is still there: what was tapped just before leaving it (a removal) still goes.
 */
export function useSameHousehold({
  userId,
  householdId,
}: Pick<AccountScope, "userId" | "householdId">): () => boolean {
  const client = useQueryClient();
  return useCallback(
    () => stillInHousehold(client, userId, householdId),
    [client, userId, householdId],
  );
}

export interface Write<R> extends Pick<WriteRunner<R>, "run" | "busy" | "reset"> {
  state: WriteState<R>;
}

/**
 * A write tried by the person, held in the screen's state. Once it went through, `refresh` runs (these kinds of
 * answers are fetched again); when the screen is gone by then, nothing of it is shown.
 */
export function useRefreshingWrite<R>(
  scope: Pick<AccountScope, "userId">,
  refresh: readonly HouseholdKind[],
): Write<R> {
  const client = useQueryClient();
  const mounted = useMounted();
  const [state, setState] = useState<WriteState<R>>({ status: "idle" });
  const [runner] = useState(() =>
    createWrite<R>({
      onChange: setState,
      refresh: () => refreshKinds(client, scope.userId, refresh),
      current: mounted,
    }),
  );
  return useMemo(
    () => ({ state, run: runner.run, busy: runner.busy, reset: runner.reset }),
    [state, runner],
  );
}
