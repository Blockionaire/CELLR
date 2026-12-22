"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  SOMMELIER_SEARCH_MIN,
  type SommelierConversationList,
  type SommelierConversationPage,
  type SommelierConversationSummary,
  type SommelierSearchResults,
  type UpdateSommelierConversation,
} from "@cellr/domain";
import { api, ApiError } from "@/lib/api";
import { EMPTY_CHAT } from "../turns";
import {
  ACTIVE_KEY,
  emptied,
  LIST_KEY,
  newDraft,
  readActive,
  SEARCH_KEY,
  setActive,
  THREADS_KEY,
  slotOf,
  threadKey,
  threadStateFrom,
  withoutSummary,
  withOlder,
  withSummary,
  type Active,
  type ListData,
  type ThreadState,
} from "./store";

const PAGE = 30;

/**
 * The list of conversations: a page at a time, the first one brought along by the page. Read again when the app
 * comes back into view (a question asked on another device is then there), never on a timer.
 */
export function useConversationList(initial: SommelierConversationList | undefined) {
  return useInfiniteQuery({
    queryKey: LIST_KEY,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      api.get<SommelierConversationList>(
        `/sommelier/conversations?limit=${PAGE}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
        { signal },
      ),
    getNextPageParam: (last) => last.next,
    ...(initial ? { initialData: { pages: [initial], pageParams: [null] } } : {}),
    gcTime: Infinity,
  });
}

/** What was typed, a moment after the typing stopped: one search per pause, not one per letter. */
export function useSettled<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Search in the person's own titles, questions and answers. Nothing is asked for fewer than two characters. */
export function useConversationSearch(text: string) {
  const q = useSettled(text.trim());
  const enabled = q.length >= SOMMELIER_SEARCH_MIN;
  const query = useQuery({
    queryKey: [...SEARCH_KEY, q],
    enabled,
    // A POST: the words travel in the body, never in an address a server or a proxy logs.
    queryFn: ({ signal }) =>
      api.post<SommelierSearchResults>("/sommelier/conversations/search", { q }, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    // Results hold a few words of a conversation: not kept once the search is closed.
    gcTime: 0,
  });
  return { ...query, searching: enabled, settled: q };
}

/** Which conversation is open. Held with the cache, so it is the same one after a wine's page. */
export function useActive(first: () => Active): Active {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ACTIVE_KEY,
    queryFn: () => readActive(client) ?? first(),
    initialData: () => readActive(client) ?? first(),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return query.data;
}

/**
 * One conversation's turns. Read when it is opened and not held yet; held, it is shown as it is (no wait, no
 * request), and read again only when the list says a question was asked in it since (another device).
 */
export function useThread(
  active: Active,
  initial: SommelierConversationPage | undefined,
  knownActivity: string | undefined,
  /** False: the chat is not part of the history (the switch is off, or it is Tonight's); nothing is held or read. */
  enabled = true,
) {
  const client = useQueryClient();
  const slot = slotOf(active);
  const query = useQuery({
    queryKey: threadKey(slot),
    enabled,
    queryFn: async ({ signal }): Promise<ThreadState> =>
      active.id
        ? threadStateFrom(
            await api.get<SommelierConversationPage>(`/sommelier/conversations/${active.id}`, {
              signal,
            }),
          )
        : (client.getQueryData<ThreadState>(threadKey(slot)) ?? EMPTY_CHAT),
    ...(initial && initial.conversation.id === active.id
      ? { initialData: threadStateFrom(initial) }
      : active.id
        ? {}
        : enabled
          ? { initialData: EMPTY_CHAT as ThreadState }
          : {}),
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: (q) => q.state.status === "error",
    retry: false,
  });
  // Asked in on another device since this copy was read: read it again (never while a question of this screen's is
  // on its way in it: its turns are then ahead of the server's).
  const held = query.data;
  const last = held?.turns.at(-1);
  const behind =
    enabled &&
    active.id !== null &&
    knownActivity !== undefined &&
    held?.lastAskedAt != null &&
    Date.parse(knownActivity) > held.lastAskedAt + 1000 &&
    last?.role !== "user";
  const { refetch, isFetching } = query;
  // Once per newer moment the list reports: a reading that fails, or that comes back no newer, is not tried again
  // until the list says something newer still (no loop on a bad connection).
  const tried = useRef<string | null>(null);
  useEffect(() => {
    const moment = `${slot}|${knownActivity}`;
    if (!behind || isFetching || tried.current === moment) return;
    tried.current = moment;
    void refetch();
  }, [behind, isFetching, refetch, slot, knownActivity]);
  return query;
}

/** The messages before the ones on screen. */
export function useOlderMessages(active: Active) {
  const client = useQueryClient();
  return useMutation({
    meta: { refresh: false },
    mutationFn: async () => {
      const key = threadKey(slotOf(active));
      const before = client.getQueryData<ThreadState>(key)?.nextBefore;
      if (!active.id || !before) return;
      const page = await api.get<SommelierConversationPage>(
        `/sommelier/conversations/${active.id}?before=${before}`,
      );
      client.setQueryData<ThreadState>(key, (state) => (state ? withOlder(state, page) : state));
    },
  });
}

/** The same change in the search results on screen: they are a second copy of the list's rows. */
const inResults = (
  client: ReturnType<typeof useQueryClient>,
  change: (results: SommelierSearchResults["results"]) => SommelierSearchResults["results"],
) =>
  client.setQueriesData<SommelierSearchResults>({ queryKey: SEARCH_KEY }, (data) =>
    data ? { ...data, results: change(data.results) } : data,
  );
const resultsWith = (
  client: ReturnType<typeof useQueryClient>,
  summary: SommelierConversationSummary,
) =>
  inResults(client, (results) =>
    results.map((r) => (r.conversation.id === summary.id ? { ...r, conversation: summary } : r)),
  );

/** Rename, pin or unpin: shown at once, put back if the server refuses. */
export function useUpdateConversation(onFailed: () => void) {
  const client = useQueryClient();
  return useMutation({
    meta: { refresh: false },
    mutationFn: ({
      conversation,
      change,
    }: {
      conversation: SommelierConversationSummary;
      change: UpdateSommelierConversation;
    }) =>
      api.patch<SommelierConversationSummary>(
        `/sommelier/conversations/${conversation.id}`,
        change,
      ),
    onMutate: async ({ conversation, change }) => {
      await client.cancelQueries({ queryKey: LIST_KEY });
      const before = client.getQueryData<ListData>(LIST_KEY);
      const changed = {
        ...conversation,
        ...(change.title !== undefined
          ? { title: change.title.trim().replace(/\s+/g, " "), titleSource: "manual" as const }
          : {}),
        ...(change.pinned !== undefined ? { pinned: change.pinned } : {}),
      };
      client.setQueryData<ListData>(LIST_KEY, (data) => withSummary(data, changed, false));
      resultsWith(client, changed);
      return { before };
    },
    onSuccess: (summary) => {
      client.setQueryData<ListData>(LIST_KEY, (data) => withSummary(data, summary, false));
      resultsWith(client, summary);
      // The open conversation's own copy of its title (shown when the list does not hold it).
      client.setQueryData<ThreadState>(threadKey(summary.id), (state) =>
        state ? { ...state, title: summary.title } : state,
      );
    },
    onError: (_error, { conversation }, context) => {
      client.setQueryData(LIST_KEY, context?.before);
      resultsWith(client, conversation);
      onFailed();
    },
  });
}

/**
 * The household the list on screen was read in. A delete sends it, so it acts on what the person saw; after a switch
 * of household the server refuses it (409) and the list is read again.
 */
function shownHousehold(client: ReturnType<typeof useQueryClient>): string {
  const householdId = client.getQueryData<ListData>(LIST_KEY)?.pages[0]?.householdId;
  // No list on screen, no delete: the delete is offered from the list only.
  if (!householdId) throw new ApiError("CONFLICT", "", false);
  return householdId;
}
/** The household changed under the screen (409): its list is read again, before anything else is deleted. */
export const householdChanged = (error: unknown) =>
  error instanceof ApiError && error.code === "CONFLICT";
const readAgainOnConflict =
  (client: ReturnType<typeof useQueryClient>) => async (error: unknown) => {
    if (!householdChanged(error)) return;
    inResults(client, () => []);
    client.removeQueries({ queryKey: THREADS_KEY });
    setActive(client, newDraft());
    await client.invalidateQueries({ queryKey: LIST_KEY });
  };

/** Deletes one conversation: on the server first; only then is it gone from the screen. */
export function useDeleteConversation() {
  const client = useQueryClient();
  return useMutation({
    meta: { refresh: false },
    mutationFn: (id: string) =>
      api.delete(`/sommelier/conversations/${id}`, { householdId: shownHousehold(client) }),
    onError: readAgainOnConflict(client),
    onSuccess: async (_void, id) => {
      // A reading of the list that is on its way still holds the conversation: it is not waited for.
      await client.cancelQueries({ queryKey: LIST_KEY });
      client.setQueryData<ListData>(LIST_KEY, (data) => withoutSummary(data, id));
      inResults(client, (results) => results.filter((r) => r.conversation.id !== id));
      client.removeQueries({ queryKey: threadKey(id), exact: true });
      if (readActive(client)?.id === id) setActive(client, newDraft());
    },
  });
}

/** Deletes every conversation of the person in this household, after they said so. */
export function useDeleteAllConversations() {
  const client = useQueryClient();
  return useMutation({
    meta: { refresh: false },
    mutationFn: () =>
      api.delete<{ deleted: number }>("/sommelier/conversations", {
        confirm: "delete-all",
        householdId: shownHousehold(client),
      }),
    onError: readAgainOnConflict(client),
    onSuccess: async () => {
      await client.cancelQueries({ queryKey: LIST_KEY });
      client.setQueryData<ListData>(LIST_KEY, (data) => emptied(data));
      inResults(client, () => []);
      client.removeQueries({ queryKey: THREADS_KEY });
      setActive(client, newDraft());
    },
  });
}
