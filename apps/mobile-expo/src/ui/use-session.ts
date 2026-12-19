import { useSyncExternalStore } from "react";
import type { SessionManager, SessionSnapshot } from "../auth/session";

const NO_SESSION: SessionSnapshot = { status: "signedOut", userId: null };
const noSubscription = () => () => {};

/** The session as React sees it. Without a runtime (the configuration is wrong) nobody is signed in. */
export function useSession(session: SessionManager | null): SessionSnapshot {
  return useSyncExternalStore(
    session ? session.subscribe : noSubscription,
    session ? session.getSnapshot : () => NO_SESSION,
  );
}
