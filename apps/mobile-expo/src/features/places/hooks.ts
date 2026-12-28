import type {
  HouseholdSummary,
  RackView,
  SmartCellarCapabilities,
  SmartStorageUnitView,
} from "@cellr/domain";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useTranslations } from "use-intl";
import type { ApiClient } from "../../api/client";
import { fetchMe } from "../../api/cellar";
import { meKey, racksKey, smartCellarKey, smartPlacesKey } from "../../api/keys";
import { fetchRacks } from "../../api/places";
import { refreshAfterChange } from "../../api/query-cache";
import { fetchSmartCellarCapabilities, fetchSmartPlaces } from "../../api/smart-places";
import { useReadOnly } from "../../ui/use-connection";
import { holdForTemplates } from "./templates";
import { getRuntime } from "../../runtime";
import { useSession } from "../../ui/use-session";
import type { Translate } from "./copy";
import { createWriteRunner, type WriteResult, type WriteRunner } from "./writes";

/**
 * Who the Places screens are for: the signed-in person and their active household. Every answer and every write
 * of these screens belongs to this pair (api/keys.ts): when it changes, the Places stack starts again from its
 * list (places/_layout.tsx keys it by `key`), so nothing of the person or household before stays on screen.
 */
export interface PlacesScope {
  api: ApiClient;
  userId: string;
  householdId: string | null;
  household: HouseholdSummary | null;
  /** `GET /me` itself, for its loading and error states. */
  me: UseQueryResult<unknown>;
  /** `${userId}:${householdId}`: what the stack and every screen are keyed by. */
  key: string;
}

export function usePlacesScope(): PlacesScope | null {
  const runtime = getRuntime();
  const ready = runtime.ok ? runtime.runtime : null;
  const session = useSession(ready ? ready.session : null);
  const userId = session.status === "signedIn" ? session.userId : null;
  const me = useQuery({
    queryKey: meKey(userId ?? ""),
    queryFn: ({ signal }) =>
      ready ? fetchMe(ready.api, signal) : Promise.reject(new Error("no runtime")),
    enabled: userId !== null && ready !== null,
  });
  if (!ready || !userId) return null; // the root layout's guard is about to take these screens away
  const householdId = me.data?.activeHouseholdId ?? null;
  return {
    api: ready.api,
    userId,
    householdId,
    household: me.data?.households.find((h) => h.id === householdId) ?? null,
    me,
    key: `${userId}:${householdId ?? "none"}`,
  };
}

/** `GET /racks`: the household's places and what sits in each spot. One answer for the list, the map and the picker. */
export function useRacks(scope: PlacesScope): UseQueryResult<RackView> {
  return useQuery({
    queryKey: racksKey(scope.userId, scope.householdId ?? "none"),
    queryFn: ({ signal }) => fetchRacks(scope.api, signal),
    enabled: scope.householdId !== null,
  });
}

/**
 * What each place is built as, from the website (api/smart-places.ts): null while it is not known, where the Smart
 * Cellar API is closed, and when it could not be read. Never an error on screen: without it a place is drawn as its
 * kind, rows and columns, as before. Not asked again for a minute (a template changes on the website, rarely).
 */
export function useSmartPlaces(scope: PlacesScope): UseQueryResult<SmartStorageUnitView[] | null> {
  return useQuery({
    queryKey: smartPlacesKey(scope.userId, scope.householdId ?? "none"),
    queryFn: ({ signal }) => fetchSmartPlaces(scope.api, signal),
    enabled: scope.householdId !== null,
    staleTime: 60_000,
    retry: 1,
  });
}

/**
 * Whether this server saves a new place's design (`GET /smart-cellar`): asked when the new-place form opens, so that
 * the form can say before saving that a place will be made plain (place-design.ts, designWrites).
 */
export function useSmartCellarCapabilities(
  scope: PlacesScope,
): UseQueryResult<SmartCellarCapabilities | null> {
  return useQuery({
    queryKey: smartCellarKey(scope.userId, scope.householdId ?? "none"),
    queryFn: ({ signal }) => fetchSmartCellarCapabilities(scope.api, signal),
    enabled: scope.householdId !== null,
    staleTime: 60_000,
    retry: 1,
  });
}

/** The longest a screen waits for the website's answer before it draws its places without it. */
export const TEMPLATES_WAIT_MS = 800;

/**
 * Whether a screen should hold its places back for a moment: the website's answer is being asked for the first time
 * and that started less than TEMPLATES_WAIT_MS ago. Without the wait a cooler is first drawn as a plain fridge and
 * then again as a cooler (and 3D built twice). Never longer: after that, or once an answer (or a failure) is in, the
 * places are drawn with what is known. Not at all without a connection or over the saved copy (offline/connection.ts):
 * then a cooler is drawn as a plain fridge at once (templates.ts, holdForTemplates).
 */
export function useTemplatesWait(
  smart: Pick<UseQueryResult<unknown>, "isPending" | "fetchStatus">,
) {
  const readOnly = useReadOnly();
  const [patient, setPatient] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setPatient(false), TEMPLATES_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  return holdForTemplates({
    patient,
    readOnly,
    isPending: smart.isPending,
    fetchStatus: smart.fetchStatus,
  });
}

/** What a screen shows of its write: on its way, or what went wrong and whether it may have gone through. */
export interface WriteState {
  busy: boolean;
  error: unknown;
  /** The last attempt may have gone through (no answer, a server error). */
  uncertain: boolean;
}

/**
 * The screen's writes (features/places/writes.ts): one at a time, never resent, the places and the cellar fetched
 * again after one went through, and nothing shown when its answer comes after the screen, the person or the household
 * changed.
 */
export function usePlaceWrite(scope: PlacesScope) {
  const client = useQueryClient();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { userId } = scope;
  // Made at the first write, not while rendering. The screen is keyed by person and household, so the runner never
  // outlives either.
  const runnerRef = useRef<WriteRunner | null>(null);
  const [state, setState] = useState<WriteState>({ busy: false, error: null, uncertain: false });

  // a write that is the first of two (a new place, before its design): no refresh between them (`run`'s option)
  const quiet = useRef(false);
  async function run<R>(
    write: () => Promise<R>,
    { refresh = true }: { refresh?: boolean } = {},
  ): Promise<WriteResult<R>> {
    runnerRef.current ??= createWriteRunner({
      refresh: () => (quiet.current ? Promise.resolve() : refreshAfterChange(client, userId)),
      current: () => mounted.current,
    });
    const runner = runnerRef.current;
    if (runner.busy()) return { status: "refused" };
    setState((s) => ({ ...s, busy: true, error: null }));
    quiet.current = !refresh;
    const result = await runner.run(write).finally(() => {
      quiet.current = false;
    });
    if (result.status === "dropped" || !mounted.current) return result;
    if (result.status === "failed")
      setState((s) => ({
        busy: false,
        error: result.error,
        // Once an attempt may have gone through, it stays so until one succeeds: the retry's refusal is read with it.
        uncertain: s.uncertain || result.uncertain,
      }));
    else setState({ busy: false, error: null, uncertain: false });
    return result;
  }
  const clear = () => setState({ busy: false, error: null, uncertain: false });
  /** Whether this screen is still the one on screen: checked before anything is shown or opened after a wait. */
  const current = () => mounted.current;
  /** The refresh a write that went through gets, for an outcome that counts as one (a place already deleted). */
  const refresh = () => refreshAfterChange(client, userId);
  return { ...state, run, clear, current, refresh };
}

/** The whole catalogue's translator, for the word builders of copy.ts (their keys are checked by copy.test.ts). */
export function useText(): Translate {
  return useTranslations() as unknown as Translate;
}

/** Whether VoiceOver is on: the place opens as a list then, which reads better than a grid of dots. */
export function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((value) => {
      if (live) setOn(value);
    });
    const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", setOn);
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);
  return on;
}
