"use client";

import {
  keepPreviousData,
  mutationOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  ERROR_MESSAGES,
  knownMessage,
  SOMMELIER_SEARCH_MIN,
  type SommelierConversationList,
  type SommelierConversationPage,
  type SommelierConversationSummary,
  type SommelierSearchResults,
  type UpdateSommelierConversation,
} from "@cellr/domain";
import { api, ApiError, errorMessage, type ErrorKey } from "@/lib/api";
import { EMPTY_CHAT } from "../turns";
import {
  emptied,
  newDraft,
  readActive,
  setActive,
  slotOf,
  threadStateFrom,
  withoutSummary,
  withOlder,
  withSummary,
  type Active,
  type HistoryKeys,
  type ListData,
  type ThreadState,
} from "./store";

const PAGE = 30;

/**
 * The household the screen shows: the one the page was drawn for, else the one its list was read in. Sent with every
 * read and change of the history; the server refuses any other (409), so nothing of another household is read,
 * begun or changed from this screen.
 */
export const shownHousehold = (client: QueryClient, keys: HistoryKeys): string | null =>
  keys.household ?? listHousehold(client.getQueryData<ListData>(keys.list));

/** An answer that came back for another household than the one on screen: never shown. */
export class ScopeChanged extends Error {
  constructor() {
    super("scope_changed");
    this.name = "ScopeChanged";
  }
}
/** The answer, if it is of the household that was expected (none expected: any). */
export function ofHousehold<T extends { householdId: string }>(
  answer: T,
  expected: string | null,
): T {
  if (expected !== null && answer.householdId !== expected) throw new ScopeChanged();
  return answer;
}
const withHousehold = (expected: string | null) =>
  expected ? `householdId=${encodeURIComponent(expected)}` : "";

/**
 * Why the screen no longer shows the right history: the household changed elsewhere ("household": the page is drawn
 * again for the new one), or the person is no longer a member ("member": what was shown of it is cleared first).
 */
export type ScopeLoss = "household" | "member";
export function scopeLoss(error: unknown): ScopeLoss | null {
  if (error instanceof ScopeChanged) return "household";
  if (!(error instanceof ApiError)) return null;
  const known = knownMessage(error.serverMessage);
  if (error.code === "CONFLICT" && known === "sommelierScopeChanged") return "household";
  if (error.code === "FORBIDDEN" && known === "sommelierNotAMember") return "member";
  return null;
}

/**
 * Everything the screen holds of this history, let go: what is on its way is cancelled (its answer is dropped), the
 * list and every conversation's turns are emptied, and a new conversation is open. For a person who is no longer a
 * member: nothing of that household stays on screen while the page is drawn again.
 */
export async function forgetScope(client: QueryClient, keys: HistoryKeys) {
  await client.cancelQueries({ queryKey: keys.root });
  client.setQueryData<ListData>(keys.list, (data) => emptied(data));
  inResults(client, keys, () => []);
  client.removeQueries({ queryKey: keys.threads });
  setActive(client, keys, newDraft());
}

/**
 * The list of conversations: a page at a time, the first one brought along by the page. Read again when the app
 * comes back into view (a question asked on another device is then there), never on a timer.
 */
export function useConversationList(
  keys: HistoryKeys,
  initial: SommelierConversationList | undefined,
) {
  const client = useQueryClient();
  // The page's first page of the list, unless it was read for another household than the page was drawn for.
  const first =
    initial && (keys.household === null || initial.householdId === keys.household)
      ? initial
      : undefined;
  return useInfiniteQuery({
    queryKey: keys.list,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => listPage(client, keys, pageParam, signal),
    getNextPageParam: (last) => last.next,
    ...(first ? { initialData: { pages: [first], pageParams: [null] } } : {}),
    gcTime: Infinity,
  });
}

/**
 * One page of the list, for the household on screen: a later page is of the household of the first one, never of
 * another (a switch elsewhere in between is refused by the server, and an answer of another household is dropped).
 */
export async function listPage(
  client: QueryClient,
  keys: HistoryKeys,
  cursor: string | null,
  signal?: AbortSignal,
): Promise<SommelierConversationList> {
  const expected = keys.household ?? (cursor ? shownHousehold(client, keys) : null);
  const query = [
    `limit=${PAGE}`,
    cursor ? `cursor=${encodeURIComponent(cursor)}` : "",
    withHousehold(expected),
  ].filter(Boolean);
  const page = await api.get<SommelierConversationList>(
    `/sommelier/conversations?${query.join("&")}`,
    signal ? { signal } : undefined,
  );
  return ofHousehold(page, expected);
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
export function useConversationSearch(keys: HistoryKeys, text: string) {
  const client = useQueryClient();
  const q = useSettled(text.trim());
  // In the household on screen only: not before the screen knows which one that is.
  const householdId = shownHousehold(client, keys);
  const enabled = q.length >= SOMMELIER_SEARCH_MIN && householdId !== null;
  const query = useQuery({
    queryKey: [...keys.search, q],
    enabled,
    queryFn: ({ signal }) => searchIn(householdId!, q, signal),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    // Results hold a few words of a conversation: not kept once the search is closed.
    gcTime: 0,
  });
  return { ...query, searching: enabled, settled: q };
}

/** A search, in the body (never in an address a server or a proxy logs), for the household on screen only. */
export const searchIn = async (householdId: string, q: string, signal?: AbortSignal) =>
  ofHousehold(
    await api.post<SommelierSearchResults>(
      "/sommelier/conversations/search",
      { q, householdId },
      signal ? { signal } : undefined,
    ),
    householdId,
  );

/** One conversation (a page of its turns), for the household on screen only. */
export async function readConversation(
  client: QueryClient,
  keys: HistoryKeys,
  id: string,
  before?: number,
  signal?: AbortSignal,
): Promise<SommelierConversationPage> {
  const expected = shownHousehold(client, keys);
  const query = [before ? `before=${before}` : "", withHousehold(expected)].filter(Boolean);
  const page = await api.get<SommelierConversationPage>(
    `/sommelier/conversations/${id}${query.length > 0 ? `?${query.join("&")}` : ""}`,
    signal ? { signal } : undefined,
  );
  return ofHousehold(page, expected);
}

/** Which conversation is open. Held with the cache, so it is the same one after a wine's page. */
export function useActive(keys: HistoryKeys, first: () => Active): Active {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: keys.active,
    queryFn: () => readActive(client, keys) ?? first(),
    initialData: () => readActive(client, keys) ?? first(),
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
  keys: HistoryKeys,
  active: Active,
  initial: SommelierConversationPage | undefined,
  knownActivity: string | undefined,
  /** False: the chat is not part of the history (the switch is off, or it is Tonight's); nothing is held or read. */
  enabled = true,
) {
  const client = useQueryClient();
  const slot = slotOf(active);
  const query = useQuery({
    queryKey: keys.thread(slot),
    enabled,
    queryFn: async ({ signal }): Promise<ThreadState> =>
      active.id
        ? threadStateFrom(await readConversation(client, keys, active.id, undefined, signal))
        : (client.getQueryData<ThreadState>(keys.thread(slot)) ?? EMPTY_CHAT),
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
export function useOlderMessages(keys: HistoryKeys, active: Active) {
  const client = useQueryClient();
  return useMutation({
    meta: { refresh: false, historyScope: keys.scope },
    mutationFn: async () => {
      const key = keys.thread(slotOf(active));
      const before = client.getQueryData<ThreadState>(key)?.nextBefore;
      if (!active.id || !before) return;
      const page = await readConversation(client, keys, active.id, before);
      // Let go meanwhile (deleted, or the screen moved to another scope): nothing is added to it.
      client.setQueryData<ThreadState>(key, (state) => (state ? withOlder(state, page) : state));
    },
  });
}

/** The same change in the search results on screen: they are a second copy of the list's rows. */
const inResults = (
  client: ReturnType<typeof useQueryClient>,
  keys: HistoryKeys,
  change: (results: SommelierSearchResults["results"]) => SommelierSearchResults["results"],
) =>
  client.setQueriesData<SommelierSearchResults>({ queryKey: keys.search }, (data) =>
    data ? { ...data, results: change(data.results) } : data,
  );
const resultsWith = (
  client: ReturnType<typeof useQueryClient>,
  keys: HistoryKeys,
  summary: SommelierConversationSummary,
) =>
  inResults(client, keys, (results) =>
    results.map((r) => (r.conversation.id === summary.id ? { ...r, conversation: summary } : r)),
  );

/** One change of a conversation: a new title, or pinned or not (one per request, as the server takes them). */
export type ConversationChange = { title: string } | { pinned: boolean };

/**
 * Rename, pin or unpin: shown at once, put back if the server refuses. `onFailed` gets the server's reason, so the
 * screen can say it (a sixth pin is refused with its own sentence). Sent with the household on screen.
 */
export function useUpdateConversation(keys: HistoryKeys, onFailed: (error: unknown) => void) {
  const client = useQueryClient();
  return useMutation({
    meta: { refresh: false, historyScope: keys.scope },
    mutationFn: ({
      conversation,
      change,
    }: {
      conversation: SommelierConversationSummary;
      change: ConversationChange;
    }) => {
      const householdId = shownHousehold(client, keys);
      if (householdId === null) throw new ScopeChanged();
      return api.patch<SommelierConversationSummary>(
        `/sommelier/conversations/${conversation.id}`,
        { ...change, householdId } satisfies UpdateSommelierConversation,
      );
    },
    onMutate: async ({ conversation, change }) => {
      await client.cancelQueries({ queryKey: keys.list });
      const before = client.getQueryData<ListData>(keys.list);
      const changed = {
        ...conversation,
        ...("title" in change
          ? { title: change.title.trim().replace(/\s+/g, " "), titleSource: "manual" as const }
          : { pinned: change.pinned }),
      };
      client.setQueryData<ListData>(keys.list, (data) => withSummary(data, changed, false));
      resultsWith(client, keys, changed);
      return { before };
    },
    onSuccess: (summary) => {
      client.setQueryData<ListData>(keys.list, (data) => withSummary(data, summary, false));
      resultsWith(client, keys, summary);
      // The open conversation's own copy of its title (shown when the list does not hold it).
      client.setQueryData<ThreadState>(keys.thread(summary.id), (state) =>
        state ? { ...state, title: summary.title } : state,
      );
    },
    onError: (error, { conversation }, context) => {
      client.setQueryData(keys.list, context?.before);
      resultsWith(client, keys, conversation);
      onFailed(error);
    },
  });
}

/**
 * A rename or pin the server refused, in words: its own reason when the app knows that sentence (a pin past the
 * limit), translated; otherwise the general "that change did not work".
 */
export const changeFailedMessage = (
  error: unknown,
  te: (key: ErrorKey) => string,
  fallback: string,
): string =>
  error instanceof ApiError && knownMessage(error.serverMessage)
    ? errorMessage(error, te, ERROR_MESSAGES)
    : fallback;

/** The household the list on screen was read in: the one a delete names, taken when its confirmation opens. */
export const listHousehold = (data: ListData | undefined): string | null =>
  data?.pages[0]?.householdId ?? null;

/**
 * A delete's confirmation still stands while the list on screen is of the household it was opened for. Read again
 * for another one meanwhile (the household changed on another device), it is closed: it would name what is no longer
 * on screen.
 */
export const confirmationStands = (
  confirmation: { householdId: string } | null,
  data: ListData | undefined,
): boolean => confirmation === null || listHousehold(data) === confirmation.householdId;

/** The household changed under the screen (409): its list is read again, before anything else is deleted. */
export const householdChanged = (error: unknown) =>
  error instanceof ApiError && error.code === "CONFLICT";
const readAgainOnConflict = (client: QueryClient, keys: HistoryKeys) => async (error: unknown) => {
  if (!householdChanged(error)) return;
  inResults(client, keys, () => []);
  client.removeQueries({ queryKey: keys.threads });
  setActive(client, keys, newDraft());
  await client.invalidateQueries({ queryKey: keys.list });
};

/**
 * What a delete acts on, as the person saw it when they were asked to confirm: the household of the list on screen
 * at that moment (never the one the list holds when the request leaves), so a switch of household on another device
 * in between is refused by the server (409) instead of deleting in the other household.
 */
export interface DeleteOne {
  id: string;
  householdId: string;
}
export interface DeleteAll {
  householdId: string;
  /** How many the confirmation said would go: shown to the person, not a limit the server applies. */
  count: number;
}

/**
 * The server deleted in `householdId`: the list on screen shows that by itself only if it is still that household's
 * (it may have been read again for another one meanwhile); otherwise it is read again.
 */
async function deletedIn(
  client: QueryClient,
  keys: HistoryKeys,
  householdId: string,
  change: () => void,
) {
  // A reading of the list that is on its way still holds what was deleted: it is not waited for.
  await client.cancelQueries({ queryKey: keys.list });
  if (listHousehold(client.getQueryData<ListData>(keys.list)) === householdId) change();
  else await client.invalidateQueries({ queryKey: keys.list });
}

/**
 * Searches and conversation reads on their way when a delete goes out, or comes back, are cancelled: what they
 * bring back was read before the delete, and could show what it deleted again. (A reading cancelled this way is
 * dropped, and the query keeps what it held; the deletes below then take out what went.)
 */
export const cancelReads = (client: QueryClient, keys: HistoryKeys) =>
  Promise.all([
    client.cancelQueries({ queryKey: keys.search }),
    client.cancelQueries({ queryKey: keys.threads }),
  ]);

/** Deletes one conversation: on the server first; only then is it gone from the screen. */
export const deleteOneOptions = (client: QueryClient, keys: HistoryKeys) =>
  mutationOptions({
    meta: { refresh: false, historyScope: keys.scope },
    mutationFn: ({ id, householdId }: DeleteOne) =>
      api.delete(`/sommelier/conversations/${id}`, { householdId }),
    onMutate: () => cancelReads(client, keys),
    onError: readAgainOnConflict(client, keys),
    onSuccess: async (_void, { id, householdId }) => {
      await cancelReads(client, keys);
      await deletedIn(client, keys, householdId, () =>
        client.setQueryData<ListData>(keys.list, (data) => withoutSummary(data, id)),
      );
      inResults(client, keys, (results) => results.filter((r) => r.conversation.id !== id));
      client.removeQueries({ queryKey: keys.thread(id), exact: true });
      if (readActive(client, keys)?.id === id) setActive(client, keys, newDraft());
    },
  });
export const useDeleteConversation = (keys: HistoryKeys) =>
  useMutation(deleteOneOptions(useQueryClient(), keys));

/** Deletes every conversation of the person in the household the confirmation named, after they said so. */
export const deleteAllOptions = (client: QueryClient, keys: HistoryKeys) =>
  mutationOptions({
    meta: { refresh: false, historyScope: keys.scope },
    mutationFn: ({ householdId }: DeleteAll) =>
      api.delete<{ deleted: number }>("/sommelier/conversations", {
        confirm: "delete-all",
        householdId,
      }),
    onMutate: () => cancelReads(client, keys),
    onError: readAgainOnConflict(client, keys),
    onSuccess: async (_result, { householdId }) => {
      await cancelReads(client, keys);
      await deletedIn(client, keys, householdId, () =>
        client.setQueryData<ListData>(keys.list, (data) => emptied(data)),
      );
      inResults(client, keys, () => []);
      client.removeQueries({ queryKey: keys.threads });
      setActive(client, keys, newDraft());
    },
  });
export const useDeleteAllConversations = (keys: HistoryKeys) =>
  useMutation(deleteAllOptions(useQueryClient(), keys));
