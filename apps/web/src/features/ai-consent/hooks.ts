"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { aiConsentView, type AiConsentPurpose, type AiConsentView, type Me } from "@cellr/domain";
import { meKey, useMe } from "@/features/account/hooks";
import { api } from "@/lib/api";

/**
 * The person's consent for one purpose, as `GET /me` gives it (packages/domain/src/ai-consent.ts), and the two
 * answers. A server that does not send it yet counts as "never asked".
 *
 * - `give(version)`: the version is the one of the text the screen SHOWED (messages `aiConsent.<purpose>.version`),
 *   with the revision the screen read. The server keeps it only while both are still current (else 409).
 * - `decline()`: a withdrawal, always kept. "Not now" is a no that is remembered: the screen does not ask again at
 *   every use, and the person can still allow it (here, or in the profile).
 */
export function useAiConsent(purpose: AiConsentPurpose) {
  const queryClient = useQueryClient();
  const me = useMe();
  const view: AiConsentView | null = me.data
    ? (me.data.aiConsent?.[purpose] ?? aiConsentView(purpose, null))
    : null;
  const save = useMutation({
    mutationFn: (change: { given: true; version: string; revision: number } | { given: false }) =>
      api.patch<Me>("/me", { aiConsent: { purpose, ...change } }),
    onSuccess: (next) => queryClient.setQueryData(meKey, next),
    // whatever came back (a 409 when the text or the record moved on), what is shown is read again
    onError: () => void queryClient.invalidateQueries({ queryKey: meKey }),
  });
  return {
    view,
    loading: me.isPending,
    /** Allowed now: the server may send data for this purpose. */
    current: view?.current === true,
    give: (version: string) =>
      save.mutateAsync({ given: true, version, revision: view?.revision ?? 0 }),
    decline: () => save.mutateAsync({ given: false }),
    pending: save.isPending,
    error: save.error,
    reset: save.reset,
  };
}
