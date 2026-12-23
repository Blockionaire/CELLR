"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  aiConsentView,
  knownMessage,
  type AiConsentPurpose,
  type AiConsentView,
  type Me,
} from "@cellr/domain";
import { meKey, useMe } from "@/features/account/hooks";
import { api, ApiError } from "@/lib/api";

type Change =
  | { given: true; version: string; revision: number; generation: string; userId: string }
  | { given: false; userId: string };

/** The server refused a change because the session is someone else now (another account signed in meanwhile). */
export const isOtherPersonError = (error: unknown) =>
  error instanceof ApiError &&
  error.code === "CONFLICT" &&
  knownMessage(error.serverMessage) === "aiConsentOtherPerson";

/** A refusal of an AI feature for lack of consent (403 CONSENT_REQUIRED). */
export const isConsentRequired = (error: unknown) =>
  error instanceof ApiError && error.code === "CONSENT_REQUIRED";

/**
 * The person's consent for one purpose, as `GET /me` gives it (packages/domain/src/ai-consent.ts), and the two
 * answers. A server that does not send it yet counts as "never asked".
 *
 * - `give(version)`: the version is the one of the text the screen SHOWED (messages `aiConsent.<purpose>.version`),
 *   with the revision and generation the screen read, and the person it showed. The server keeps it only while all
 *   of them are still current (else 409).
 * - `decline()`: a withdrawal, always kept, for the person the screen showed. "Not now" is a no that is remembered:
 *   the screen does not ask again at every use, and the person can still allow it (here, or in the profile).
 * - `refresh()`: reads the consent again. A screen calls it whenever the server refused something for lack of
 *   consent, since what is cached may be older than the answer (a withdrawal in another tab, a restored database).
 *
 * When the server answers that someone else is signed in now, nothing cached about the previous person may stay:
 * everything is dropped and the page loads again for whoever is signed in (as after signing out).
 */
export function useAiConsent(purpose: AiConsentPurpose, initialMe?: Me) {
  const queryClient = useQueryClient();
  const me = useMe(initialMe);
  const view: AiConsentView | null = me.data
    ? (me.data.aiConsent?.[purpose] ?? aiConsentView(purpose, null))
    : null;
  const userId = me.data?.userId ?? null;
  const save = useMutation({
    mutationFn: async (change: Change) =>
      api.patch<Me>("/me", { aiConsent: { purpose, ...change } }),
    onSuccess: (next) => queryClient.setQueryData(meKey, next),
    onError: (error) => {
      if (isOtherPersonError(error)) {
        queryClient.clear();
        window.location.reload();
        return;
      }
      // whatever else came back (a 409 when the text or the record moved on), what is shown is read again
      void queryClient.invalidateQueries({ queryKey: meKey });
    },
  });
  const notYet = () =>
    new ApiError("CONFLICT", "Your choice about the AI can't be saved yet.", false);
  return {
    view,
    loading: me.isPending,
    /** `GET /me` is being read (again): what `view` says may be about to change. */
    fetching: me.isFetching,
    /** Allowed now, as far as the cached record says: the server may send data for this purpose. */
    current: view?.current === true,
    give: (version: string) =>
      !userId || !view?.generation
        ? Promise.reject(notYet())
        : save.mutateAsync({
            given: true,
            version,
            revision: view.revision,
            generation: view.generation,
            userId,
          }),
    decline: () =>
      !userId ? Promise.reject(notYet()) : save.mutateAsync({ given: false, userId }),
    refresh: () => queryClient.invalidateQueries({ queryKey: meKey }),
    pending: save.isPending,
    error: save.error,
    reset: save.reset,
  };
}
