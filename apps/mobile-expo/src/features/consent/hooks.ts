import type { Me } from "@cellr/domain";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fetchMe } from "../../api/cellar";
import { appTooOld, wineConsentOf, type WineConsent } from "../../api/consent";
import { meKey } from "../../api/keys";
import type { Runtime } from "../../runtime";
import type { Translate } from "../places/copy";
import { createConsentChanger, type ConsentChanger } from "./changes";

export interface ConsentControl {
  userId: string;
  /** `GET /me`, read afresh whenever a consent screen or prompt opens. */
  me: UseQueryResult<Me>;
  /** Null while `GET /me` is not there. */
  consent: WineConsent | null;
  /** The version of the text on screen (the shared catalogue's `aiConsent.wine.version`). */
  version: string;
  /** The server asks for a text this app cannot show: no grant, an update instead. */
  tooOld: boolean;
  /** A withdrawal of this person got no answer: no photo goes until it is settled. */
  unsure: boolean;
  busy: boolean;
  error: unknown;
  /** The last change went through. */
  saved: boolean;
  allow(): Promise<boolean>;
  withdraw(): Promise<void>;
  reload(): void;
}

/**
 * The person's wine consent on a screen: shown for, and changed only for, `userId` in the session the screen opened
 * in (features/consent/changes.ts). Every screen that asks (the scanner's prompt, the consent screen) uses this.
 */
export function useWineConsent(runtime: Runtime, userId: string, t: Translate): ConsentControl {
  const client = useQueryClient();
  const me = useQuery({
    queryKey: meKey(userId),
    queryFn: ({ signal }) => fetchMe(runtime.api, signal),
    refetchOnMount: "always",
  });
  const unsureStore = runtime.unsureWithdrawals;
  const unsure = useUnsureWithdrawal({ runtime, userId });
  const [generation] = useState(() => runtime.api.generation());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const changer = useRef<ConsentChanger | null>(null);
  const changerOf = () =>
    (changer.current ??= createConsentChanger({
      api: runtime.api,
      client,
      unsure: unsureStore,
      audience: {
        userId,
        generation,
        currentUser: () => runtime.session.getSnapshot().userId,
      },
      current: () => mounted.current,
    }));
  const [state, setState] = useState<{ busy: boolean; error: unknown; saved: boolean }>({
    busy: false,
    error: null,
    saved: false,
  });

  const data = me.data?.userId === userId ? me.data : undefined;
  const consent = data ? wineConsentOf(data) : null;
  const version = t("aiConsent.wine.version");
  const tooOld =
    consent?.kind === "known" && !consent.view.current && appTooOld(consent.view, version);
  // An answer that says consent is not current settles a withdrawal that got no answer (api/consent.ts).
  const settled = consent?.kind === "known" && !consent.view.current;
  useEffect(() => {
    if (settled) unsureStore.set(userId, false);
  }, [settled, unsureStore, userId]);

  async function change(send: (c: ConsentChanger) => ReturnType<ConsentChanger["allow"]>) {
    setState({ busy: true, error: null, saved: false });
    const result = await send(changerOf());
    if (!mounted.current || result.status === "dropped" || result.status === "refused") {
      if (mounted.current) setState((s) => ({ ...s, busy: false }));
      return false;
    }
    if (result.status === "failed") {
      setState({ busy: false, error: result.error, saved: false });
      return false;
    }
    setState({ busy: false, error: null, saved: true });
    return true;
  }

  return {
    userId,
    me,
    consent,
    version,
    tooOld,
    unsure,
    ...state,
    allow: () => {
      // only what is on screen: a known consent, a text this app shows, the revision the person saw
      if (consent?.kind !== "known" || tooOld) return Promise.resolve(false);
      const { revision } = consent.view;
      return change((c) => c.allow(version, revision));
    },
    withdraw: async () => {
      await change((c) => c.withdraw());
    },
    reload: () => void me.refetch(),
  };
}

/** Whether a withdrawal of this person got no answer (api/consent.ts `UnsureWithdrawals`), kept up to date. */
export function useUnsureWithdrawal(scope: { runtime: Runtime; userId: string }): boolean {
  const store = scope.runtime.unsureWithdrawals;
  return useSyncExternalStore(store.subscribe, () => store.has(scope.userId));
}
