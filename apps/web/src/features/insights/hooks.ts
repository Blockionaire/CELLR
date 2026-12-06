"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  BottleExtras,
  BottleExtrasView,
  RemindersView,
  VintageInsightView,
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

/** Asks the AI for a profile of the wine; the answer replaces what was shown. */
export function useGenerateInsight(vintageId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<VintageInsightView>(`/cellar/${vintageId}/insight`),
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
