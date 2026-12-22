import type { Me } from "@cellr/domain";
import type { QueryClient } from "@tanstack/react-query";
import { meKey } from "../api/keys";
import type { ScanFlow } from "./flow";

/**
 * WHO AND WHICH HOUSEHOLD A SCAN IS FOR. The server adds a bottle to the person's ACTIVE household, so a scan begun
 * in household A must never be saved after B became active (here, on the web, or by an invite accepted elsewhere).
 * The scan in progress lives outside every screen (scan/store.ts: it survives leaving the scanner when its save may
 * have gone through), so no screen's key can drop it. This does: whenever the person or the household the app knows
 * of may have changed (the session, or any answer of `GET /me` landing in the query cache), the flow is told, and
 * drops a draft of anyone or any household else (scan/flow.ts, `scopeChanged`).
 *
 * The household is the app's latest `GET /me`. A switch made elsewhere is seen when `me` is fetched again: when the
 * scanner opens (it asks `me` afresh, features/add/hooks.ts) and whenever the app asks it. Between such a switch and
 * that answer, the server alone knows; a save then goes to the newly active household. That window is the
 * register's risk R-NAT-7 (no household is named in a write of the API).
 */

export interface ScanScope {
  userId: string | null;
  /** Undefined: not known yet (no answer of `GET /me` for this person). */
  householdId: string | null | undefined;
}

/** The person signed in and the household their latest `GET /me` says is active. */
export function scopeOf(userId: string | null, client: QueryClient): ScanScope {
  if (!userId) return { userId: null, householdId: undefined };
  const me = client.getQueryData<Me>(meKey(userId));
  return { userId, householdId: me ? me.activeHouseholdId : undefined };
}

/**
 * Tells the flow about every change of person or household, from now on (and once at once). `subscribe` is called
 * with a listener that may fire for anything; only a change of the scope is passed on. Answers the unsubscribe.
 */
export function bindScanToScope(options: {
  flow: Pick<ScanFlow, "scopeChanged">;
  scope: () => ScanScope;
  subscribe: (listener: () => void) => () => void;
}): () => void {
  let last: ScanScope | null = null;
  const check = () => {
    const now = options.scope();
    if (last && last.userId === now.userId && last.householdId === now.householdId) return;
    last = now;
    void options.flow.scopeChanged(now.userId, now.householdId);
  };
  const unsubscribe = options.subscribe(check);
  check();
  return unsubscribe;
}
