"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SERVER_PROFILE_WAIT_MS,
  serverProfileWaitMs,
  type BottleExtras,
  type BottleExtrasView,
  type RemindersView,
  type VintageInsightView,
  type WriteProfile,
} from "@cellr/domain";
import { api } from "@/lib/api";

export const insightKey = (vintageId: string) => ["insight", vintageId] as const;
export const extrasKey = (vintageId: string) => ["extras", vintageId] as const;
export const remindersKey = ["reminders"] as const;

export const useInsight = (vintageId: string) =>
  useQuery({
    queryKey: insightKey(vintageId),
    queryFn: () => api.get<VintageInsightView>(`/cellar/${vintageId}/insight`),
  });

/**
 * Asks the AI for a profile of the wine; the answer replaces what was shown. `rewriteIn`: one that is in another language,
 * written again in this one.
 */
export function useGenerateInsight(vintageId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (write: WriteProfile | void) =>
      api.post<VintageInsightView>(`/cellar/${vintageId}/insight`, write ?? undefined),
    onSuccess: (view) => {
      queryClient.setQueryData(insightKey(vintageId), view);
      // the AI also sets the drinking window, which the wine page keeps in its own copy
      void queryClient.invalidateQueries({ queryKey: ["vintage", vintageId] });
    },
  });
}

/**
 * Set while a profile is being written for a vintage without the person asking on that page (a single add, a batch's
 * profile queue): the wine page and the "added" card read it to say "writing…" instead of offering the button.
 * Whoever sets it true sets it false again, whatever happens.
 */
export const insightPendingKey = (vintageId: string) => ["insight-pending", vintageId] as const;

/**
 * Set by an add whose answer said the server writes the profile itself (CELLR_AUTO_PROFILE), to the moment that
 * answer came (ms since 1970); null otherwise. See `useServerWriting`.
 */
export const serverWritingKey = (vintageId: string) =>
  ["insight-server-writing", vintageId] as const;

/** The longest one re-read of a profile the server writes may take. */
const READ_LIMIT_MS = 8_000;

/**
 * Whether the server is writing this wine's profile itself right now. While it is, and only while the card that
 * asks is on screen, the profile is read again on the shared schedule (@cellr/domain `serverProfileWaitMs`: every
 * few seconds in the first minute, calmer after it, for at most five minutes). When it lands it is shown, and what
 * it set (the drinking window) is refreshed; when the wait is over, the card offers its button again.
 */
export function useServerWriting(vintageId: string, hasProfile: boolean): boolean {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { data: since } = useQuery<number | null>({
    queryKey: serverWritingKey(vintageId),
    queryFn: () => null,
    enabled: false,
    initialData: null,
    staleTime: Infinity,
  });
  // a wait that is already over is cleared by the effect at once (the time is read there, not while drawing)
  const waiting = typeof since === "number" && !hasProfile;
  useEffect(() => {
    if (typeof since !== "number") return;
    const done = () => queryClient.setQueryData(serverWritingKey(vintageId), null);
    if (hasProfile) return void done();
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The wait ends after five minutes whatever the reads do: a read that hangs never keeps "being written" on.
    const end = setTimeout(done, Math.max(0, since + SERVER_PROFILE_WAIT_MS - Date.now()));
    let reading: AbortController | undefined;
    const next = () => {
      const wait = serverProfileWaitMs(Date.now() - since);
      // the wait is over: the card offers its button again
      if (wait === null) return void done();
      timer = setTimeout(() => {
        // each read has its own time limit, so a hung one is given up and the next one planned
        const read = (reading = new AbortController());
        const limit = setTimeout(() => read.abort(), READ_LIMIT_MS);
        void api
          .get<VintageInsightView>(`/cellar/${vintageId}/insight`, { signal: read.signal })
          .finally(() => clearTimeout(limit))
          .then((view) => {
            if (!live) return;
            if (view.insight || !view.ready) {
              queryClient.setQueryData(insightKey(vintageId), view);
              done();
              if (view.insight) {
                // the profile also sets the drinking window: refresh what shows it
                void queryClient.invalidateQueries({ queryKey: ["vintage", vintageId] });
                router.refresh();
              }
              return;
            }
            next();
          })
          // offline or a blip: the next read tries again
          .catch(() => live && next());
      }, wait);
    };
    next();
    return () => {
      live = false;
      clearTimeout(timer);
      clearTimeout(end);
      reading?.abort();
    };
  }, [since, hasProfile, vintageId, queryClient, router]);
  return waiting;
}

/**
 * The profile from what already exists: the household's own, or the shared profile of this exact wine and vintage
 * (which the server then keeps for the household). No AI call and nothing counted against the hourly allowance; an
 * answer with `insight: null` means there is nothing to reuse. For checking many wines at once (a batch).
 */
export const reuseInsight = (vintageId: string) =>
  api.patch<VintageInsightView>(`/cellar/${vintageId}/insight`, {});

/** Has the profile written (one AI call, counted against the hourly allowance), as `useGenerateInsight` does. */
export const generateInsight = (vintageId: string) =>
  api.post<VintageInsightView>(`/cellar/${vintageId}/insight`);

/** Looks up what a bottle sells for today, on the web, with sources (the server allows it once a month). */
export function useValuate(vintageId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<VintageInsightView>(`/cellar/${vintageId}/value`),
    onSuccess: (view) => queryClient.setQueryData(insightKey(vintageId), view),
  });
}

export function useSaveMyValue(vintageId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (myValueCents: number | null) =>
      api.put<VintageInsightView>(`/cellar/${vintageId}/insight`, { myValueCents }),
    onSuccess: (view) => queryClient.setQueryData(insightKey(vintageId), view),
  });
}

export const useExtras = (vintageId: string) =>
  useQuery({
    queryKey: extrasKey(vintageId),
    queryFn: () =>
      api.get<{ ready: boolean; items: BottleExtrasView[] }>(`/cellar/${vintageId}/extras`),
  });

export function useSaveExtras(vintageId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { bottleId: string; extras: BottleExtras }) =>
      api.put<BottleExtrasView>(`/bottles/${input.bottleId}/extras`, input.extras),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: extrasKey(vintageId) }),
        queryClient.invalidateQueries({ queryKey: remindersKey }),
      ]),
  });
}

export const useReminders = () =>
  useQuery({ queryKey: remindersKey, queryFn: () => api.get<RemindersView>("/reminders") });
