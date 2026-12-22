import type { HouseholdDetail, HouseholdSummary, Me } from "@cellr/domain";
import {
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { fetchMe } from "../../api/cellar";
import type { ApiClient } from "../../api/client";
import { fetchHousehold } from "../../api/households";
import { meKey, membersKey } from "../../api/keys";
import { getRuntime, type Runtime } from "../../runtime";
import { useSession } from "../../ui/use-session";
import type { Translate } from "../places/copy";
import { createWriteRunner, type WriteResult, type WriteRunner } from "../places/writes";
import { refreshAccount } from "./cache";

/**
 * Who the Profile screens are for: the signed-in person and their active household. Every answer and every write
 * of these screens belongs to this pair: when it changes (another household chosen, a new sign-in), the Profile
 * stack starts again from its first screen (profile/_layout.tsx keys it by `key`), so nothing of the household
 * before stays on screen.
 */
export interface AccountScope {
  runtime: Runtime;
  api: ApiClient;
  userId: string;
  /** `GET /me` itself, for its loading and error states. */
  me: UseQueryResult<Me>;
  householdId: string | null;
  household: HouseholdSummary | null;
  /** `${userId}:${householdId}`: what the stack and the screens are keyed by. */
  key: string;
}

export function useAccountScope(): AccountScope | null {
  const result = getRuntime();
  const runtime = result.ok ? result.runtime : null;
  const session = useSession(runtime ? runtime.session : null);
  const userId = session.status === "signedIn" ? session.userId : null;
  const me = useQuery({
    queryKey: meKey(userId ?? ""),
    queryFn: ({ signal }) =>
      runtime ? fetchMe(runtime.api, signal) : Promise.reject(new Error("no runtime")),
    enabled: userId !== null && runtime !== null,
  });
  if (!runtime || !userId) return null; // the root layout's guard is about to take these screens away
  const householdId = me.data?.activeHouseholdId ?? null;
  return {
    runtime,
    api: runtime.api,
    userId,
    me,
    householdId,
    household: me.data?.households.find((h) => h.id === householdId) ?? null,
    key: `${userId}:${householdId ?? "none"}`,
  };
}

/** `GET /households/:id`: one of my households with its members (key `membersKey`). */
export function useHousehold(
  scope: AccountScope,
  householdId: string | null,
): UseQueryResult<HouseholdDetail> {
  return useQuery({
    queryKey: membersKey(scope.userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchHousehold(scope.api, householdId!, signal),
    enabled: householdId !== null,
  });
}

/** Every one of my households with its members: what deleting the account will do to each (model.ts). */
export function useAllHouseholds(scope: AccountScope): UseQueryResult<HouseholdDetail>[] {
  const households = scope.me.data?.households ?? [];
  return useQueries({
    queries: households.map((h) => ({
      queryKey: membersKey(scope.userId, h.id),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchHousehold(scope.api, h.id, signal),
    })),
  });
}

export interface WriteState {
  busy: boolean;
  error: unknown;
  /** An attempt may have gone through (no answer, a server error), until one succeeds. */
  uncertain: boolean;
}

/**
 * A screen's writes, as the Places screens make them (features/places/writes.ts): one at a time, never resent by the
 * app, `Me` and the members fetched again after one went through, and nothing shown when its answer comes after the
 * screen, the person or the household changed.
 */
export function useAccountWrite(scope: AccountScope) {
  const client = useQueryClient();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { userId } = scope;
  const runnerRef = useRef<WriteRunner | null>(null);
  const [state, setState] = useState<WriteState>({ busy: false, error: null, uncertain: false });

  async function run<R>(write: () => Promise<R>): Promise<WriteResult<R>> {
    runnerRef.current ??= createWriteRunner({
      refresh: () => refreshAccount(client, userId),
      current: () => mounted.current,
    });
    const runner = runnerRef.current;
    if (runner.busy()) return { status: "refused" };
    setState((s) => ({ ...s, busy: true, error: null }));
    const result = await runner.run(write);
    if (result.status === "dropped" || !mounted.current) return result;
    if (result.status === "failed")
      setState((s) => ({
        busy: false,
        error: result.error,
        uncertain: s.uncertain || result.uncertain,
      }));
    else setState({ busy: false, error: null, uncertain: false });
    return result;
  }
  const clear = () => setState({ busy: false, error: null, uncertain: false });
  const current = () => mounted.current;
  return { ...state, run, clear, current, client };
}

/** The whole catalogue's translator, for the word builders (their keys are checked by copy.test.ts). */
export function useText(): Translate {
  return useTranslations() as unknown as Translate;
}
