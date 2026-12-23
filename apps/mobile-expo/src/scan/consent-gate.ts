import type { Me } from "@cellr/domain";
import type { QueryClient } from "@tanstack/react-query";
import { fetchMe } from "../api/cellar";
import type { ApiClient } from "../api/client";
import { mayReadLabels, settleUnsure, wineConsentOf, type UnsureWithdrawals } from "../api/consent";
import { meKey } from "../api/keys";

/**
 * THE AI CONSENT GATE: the one place that decides whether a label photo may be sent to be read
 * (docs/mobile/NATIVE-APP-PLAN.md §3, WP3; App Review guideline 5.1.2(i): ask before personal data goes to a
 * third-party AI). The scan flow asks it right before the photo's files are read for the upload (scan/flow.ts,
 * `read`), every time, also for "Try again" and "Read it again". When it answers "needed", nothing is read or sent:
 * the draft says `consentNeeded`, the photo is kept, and the scanner asks (features/consent/consent-panel.tsx).
 *
 * It reads `GET /me` afresh every time, for the person the photo is for, and lets the photo go only with a current
 * consent for the purpose `wine` (api/consent.ts). Never asked, withdrawn, outdated, unreadable, an answer for someone
 * else, or a withdrawal that got no answer: "needed". `GET /me` failing: the read fails (nothing is sent), and the
 * scanner offers to try again. One exception: a server that does not send `aiConsent` at all does not know consent
 * yet (before #294 is deployed); then, outside production builds only, photos go as before WP3, with the notice of where
 * they go (`scan.privacy`). In a production build a missing or unreadable `aiConsent` is no consent.
 */

export type ConsentAnswer = "granted" | "needed";

export interface AiConsentGate {
  /** Asked right before a label photo of this person would be sent to be read. */
  beforeSendingPhoto(userId: string): ConsentAnswer | Promise<ConsentAnswer>;
  /**
   * Synchronous: the withdrawals tapped for this person so far (UnsureWithdrawals). Read before the gate is asked and
   * again right before every send: a change means a withdrawal came since, and the photo is not sent.
   */
  withdrawals?(userId: string): number;
}

export function createAiConsentGate(deps: {
  /** `GET /me` for this person, now; null when the session is no longer theirs. Throws when it cannot be read. */
  readMe(userId: string): Promise<Me | null>;
  unsure: UnsureWithdrawals;
  /** A production build: an answer without `aiConsent` is no consent (api/consent.ts `wineConsentOf`). */
  production: boolean;
}): AiConsentGate {
  return {
    withdrawals: (userId) => deps.unsure.withdrawals(userId),
    async beforeSendingPhoto(userId) {
      // a withdrawal the Keychain kept from the launch before counts before anything is decided
      await deps.unsure.ready();
      const me = await deps.readMe(userId);
      if (!me || me.userId !== userId) return "needed";
      const consent = wineConsentOf(me, { production: deps.production });
      settleUnsure(deps.unsure, userId, consent);
      // a withdrawal that got no answer (also one sent while this read was on its way) wins over the answer
      if (deps.unsure.has(userId)) return "needed";
      return mayReadLabels(consent) ? "granted" : "needed";
    },
  };
}

/**
 * `GET /me` now, for the gate: only while this person is signed in, and only an answer about them, from the session
 * it was asked in (else null). The answer replaces the cached one, so every screen shows the consent as it is now.
 */
export function meReader(deps: {
  api: ApiClient;
  client: QueryClient;
  currentUser: () => string | null;
}): (userId: string) => Promise<Me | null> {
  const { api, client, currentUser } = deps;
  return async (userId) => {
    if (currentUser() !== userId) return null;
    const generation = api.generation();
    const me = await fetchMe(api);
    if (api.generation() !== generation || currentUser() !== userId || me.userId !== userId)
      return null;
    client.setQueryData(meKey(userId), me);
    return me;
  };
}

/**
 * Every answer of `GET /me` that comes into the cache (the root layout reads it at launch, every screen afterwards)
 * settles a withdrawal that got no answer when it says consent is not current: this is how one kept in the Keychain
 * across a restart is settled on the next start (api/consent.ts). Answers the unsubscribe.
 */
export function settleFromAnswers(deps: {
  client: QueryClient;
  unsure: UnsureWithdrawals;
  production: boolean;
}): () => void {
  const { client, unsure, production } = deps;
  return client.getQueryCache().subscribe((event) => {
    const { queryKey, state } = event.query;
    if (event.type !== "updated" || queryKey[0] !== "me" || typeof queryKey[1] !== "string") return;
    const me = state.data as Me | undefined;
    if (!me || me.userId !== queryKey[1] || !unsure.has(me.userId)) return;
    settleUnsure(unsure, me.userId, wineConsentOf(me, { production }));
  });
}
