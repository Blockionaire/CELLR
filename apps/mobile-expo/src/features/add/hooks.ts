import type { WineSummary, WineYears } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { fetchCellar, fetchMe } from "../../api/cellar";
import { fetchWines, searchCatalog } from "../../api/catalog";
import { cellarKey, meKey } from "../../api/keys";
import { getRuntime, type Runtime } from "../../runtime";
import { useSession } from "../../ui/use-session";
import type { PlacesScope } from "../places/hooks";
import { ownWinesOf } from "./own-wines";
import { createWineSearch, type SearchState, type WineSearch } from "./search";

/**
 * Who an add is for: the signed-in person and their active household, as the Places screens have it
 * (features/places/hooks.ts), plus the runtime. `GET /me` is asked afresh whenever a screen of adding opens, so a
 * household switched on the web is seen before anything is saved here (scan/scope.ts then drops a scan of the
 * household before). Every add screen is keyed by `key`: another person or household starts it again, empty.
 */
export interface AddScope extends PlacesScope {
  runtime: Runtime;
}

export function useAddScope(): AddScope | null {
  const runtime = getRuntime();
  const ready = runtime.ok ? runtime.runtime : null;
  const session = useSession(ready ? ready.session : null);
  const userId = session.status === "signedIn" ? session.userId : null;
  const me = useQuery({
    queryKey: meKey(userId ?? ""),
    queryFn: ({ signal }) =>
      ready ? fetchMe(ready.api, signal) : Promise.reject(new Error("no runtime")),
    enabled: userId !== null && ready !== null,
    refetchOnMount: "always",
  });
  if (!ready || !userId) return null; // the root layout's guard is about to take these screens away
  const householdId = me.data?.activeHouseholdId ?? null;
  return {
    runtime: ready,
    api: ready.api,
    userId,
    householdId,
    household: me.data?.households.find((h) => h.id === householdId) ?? null,
    me,
    key: `${userId}:${householdId ?? "none"}`,
  };
}

/** Whether the screen that calls it is still on screen: checked before anything is shown after a wait. */
export function useMounted(): () => boolean {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return () => mounted.current;
}

/** A store of plain TypeScript (the manual add, the search) as React sees it. */
export function useStore<T>(store: { get(): T; subscribe(listener: () => void): () => void }): T {
  return useSyncExternalStore(store.subscribe, store.get);
}

/** The household's own wines, and how many bottles there are of each. */
export interface OwnCellar {
  wines: WineSummary[];
  bottles: ReadonlyMap<string, number>;
  /** And of which years. */
  years: WineYears;
  /** Whether the cellar is known: without it nothing says that a wine is not there. */
  loaded: boolean;
}

/**
 * What is in the cellar now, from the same answer as the Cellar tab (`GET /cellar`, the same cache), to say on a wine
 * how many there are already. Empty until it is known, or when it cannot be read: then nothing is said, never "none".
 */
export function useOwnCellar(scope: AddScope): OwnCellar {
  const { api, userId, householdId } = scope;
  const cellar = useQuery({
    queryKey: cellarKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchCellar(api, signal),
    enabled: householdId !== null,
  });
  const items = cellar.data?.items;
  return useMemo(() => ({ ...ownWinesOf(items ?? []), loaded: items !== undefined }), [items]);
}

/** The catalogue search of one screen (features/add/search.ts): made once, stopped when the screen goes. */
export function useWineSearch(scope: AddScope): { search: WineSearch; state: SearchState } {
  const [search] = useState(() =>
    createWineSearch({
      search: (query, signal) => searchCatalog(scope.api, query, signal),
      wines: (signal) => fetchWines(scope.api, signal),
    }),
  );
  useEffect(() => () => search.dispose(), [search]);
  const state = useSyncExternalStore(search.subscribe, search.getState);
  return { search, state };
}
