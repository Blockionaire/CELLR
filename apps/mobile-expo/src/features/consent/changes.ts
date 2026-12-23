import type { Me } from "@cellr/domain";
import type { QueryClient } from "@tanstack/react-query";
import type { ApiClient } from "../../api/client";
import {
  changeConsent,
  consentRefusal,
  settleUnsure,
  wineConsentOf,
  type ConsentAudience,
  type UnsureWithdrawals,
} from "../../api/consent";
import { meKey } from "../../api/keys";
import { meReader } from "../../scan/consent-gate";
import { createWriteRunner, type WriteResult } from "../places/writes";

/**
 * GIVING AND WITHDRAWING THE WINE CONSENT (WP3): what a tap on "Allow" or "Withdraw" does, in plain TypeScript so the
 * tests (and residue.test.ts) run exactly this.
 *
 * - One change at a time, never resent by the app (the one write runner, api/write-runner.ts). A grant that was
 *   refused (409: the text changed, the record moved on, not yet) is not repeated: `GET /me` is read again, and the
 *   person sees the consent as it is now and decides.
 * - After every failure, `GET /me` is read again: the cache is never trusted about consent after a refusal.
 * - A withdrawal counts from the tap: from then on no label photo goes (UnsureWithdrawals), until an answer settles
 *   it: only an answer to a withdrawal, a `GET /me` that says consent is not current, or a successful new grant lifts
 *   it. A failure never does, however certain: an earlier attempt without an answer may still have arrived.
 * - Only for the account the screen was shown to (`ConsentAudience`, api/consent.ts), and an answer is put in the
 *   cache only while that person is still signed in.
 */
export interface ConsentChanger {
  busy(): boolean;
  /** Agrees to the text of `version` (the one on screen), with the `revision` and `generation` of the view seen. */
  allow(version: string, seen: { revision: number; generation: string }): Promise<WriteResult<Me>>;
  withdraw(): Promise<WriteResult<Me>>;
}

export function createConsentChanger(deps: {
  api: ApiClient;
  client: QueryClient;
  unsure: UnsureWithdrawals;
  audience: ConsentAudience;
  /** Whether the screen that asked is still there. */
  current: () => boolean;
  /** A production build (api/consent.ts `wineConsentOf`). */
  production: boolean;
}): ConsentChanger {
  const { api, client, unsure, audience, production } = deps;
  const { userId } = audience;
  const key = meKey(userId);
  /** Fetched again, whatever is on its way being cancelled first (an answer from before the change is not it). */
  const reread = async () => {
    await client.cancelQueries({ queryKey: key });
    await client.invalidateQueries({ queryKey: key });
  };
  const runner = createWriteRunner({ refresh: reread, current: deps.current });
  /** After a failure: `GET /me` itself, now, for this person only (never the cache's word about consent). */
  const readAgain = meReader({ api, client, currentUser: audience.currentUser });
  const lookAgain = () =>
    void readAgain(userId)
      .then((me) => {
        if (me) settleUnsure(unsure, userId, wineConsentOf(me, { production }));
      })
      .catch(() => undefined);
  /**
   * After any failure this person's `GET /me` is read again. Except "signed in as someone else now" (409): the API
   * client has started the recovery for that already (auth/person-recovery.ts, which drops what the app holds of the
   * person and reads `GET /me` itself); a second clean-up or read here would only cancel it.
   */
  const afterFailure = (error: unknown) => {
    if (consentRefusal(error) !== "otherPerson") lookAgain();
  };
  /** The answer, while it is still this person's; handed on as the write's result. */
  const keep = (me: Me): Me => {
    if (audience.currentUser() === userId && me.userId === userId) client.setQueryData(key, me);
    return me;
  };

  return {
    busy: runner.busy,

    async allow(version, seen) {
      const change = { given: true as const, version, ...seen };
      // the answer goes in the cache before the runner reads GET /me again, so the newer read is the one that stays
      const result = await runner.run(async () => keep(await changeConsent(api, change, audience)));
      if (result.status === "done") {
        unsure.set(userId, false); // decided again, and the server kept it
      } else if (result.status === "failed") afterFailure(result.error);
      return result;
    },

    async withdraw() {
      if (runner.busy()) return { status: "refused" };
      unsure.set(userId, true);
      const result = await runner.run(async () =>
        keep(await changeConsent(api, { given: false }, audience)),
      );
      if (result.status === "done") {
        unsure.set(userId, false);
      } else if (result.status === "failed") {
        // Stays unsure, also after a certain refusal: an earlier attempt without an answer may have gone through.
        // GET /me is read again; one that says consent is not current settles it.
        afterFailure(result.error);
      }
      // dropped (signed out meanwhile): it stays unsure for this person, who never sees it settled here
      return result;
    },
  };
}
