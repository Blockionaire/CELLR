import { useEffect, useSyncExternalStore } from "react";
import type { SessionStatus } from "../../auth/session";
import { introMarker } from "../../device/intro-marker";
import { createIntroStore, introWanted } from "./store";

const store = createIntroStore(introMarker);

/** The introduction is over: sign-in takes its place (the guard in app/_layout.tsx). */
export const finishIntro = store.finish;

/**
 * For the root layout: whether the introduction stands before sign-in. Someone who is signed in has no use for it, so
 * it counts as seen from then on, also after they sign out.
 */
export function useIntro(status: SessionStatus | null): boolean {
  const seen = useSyncExternalStore(store.subscribe, store.seen);
  useEffect(() => {
    if (status === "signedIn") store.finish();
  }, [status]);
  return introWanted(status, seen);
}
