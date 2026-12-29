import { savedPictures, type PictureToken } from "./image-source";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import { fetchMe } from "../../api/cellar";
import { meKey } from "../../api/keys";
import type { SessionManager } from "../../auth/session";
import { getRuntime, type Runtime } from "../../runtime";
import { usePageWaits, useReadOnly } from "../../ui/use-connection";
import { useSession } from "../../ui/use-session";
import { createCellarWrites, type CellarWrites } from "./actions";
import { Undos, type UndoState } from "./undo";
import { createWriteRunner, type WriteRunner, type WriteState } from "./write";

/**
 * Who is looking, and at which household: the person from the session, the household from `GET /me` (the same
 * answer the root layout reads, so no second request). Every query key of the cellar's screens carries both
 * (api/keys.ts), so an answer of one person or household is never shown for another; a screen keys its own state
 * on `scope` too, so a household switch starts it afresh (nothing typed or chosen for the last one stays).
 */
export interface CellarContext {
  runtime: Runtime;
  userId: string;
  /** null while `GET /me` has not answered, or says there is no active household. */
  householdId: string | null;
  householdName: string | null;
  me: ReturnType<typeof useMe>;
  writes: CellarWrites;
  /** `${userId}:${householdId}`: the key a screen's own state lives under. */
  scope: string;
}

function useMe(runtime: Runtime | null, userId: string | null) {
  return useQuery({
    queryKey: meKey(userId ?? ""),
    queryFn: ({ signal }) =>
      runtime ? fetchMe(runtime.api, signal) : Promise.reject(new Error("no runtime")),
    enabled: runtime !== null && userId !== null,
  });
}

/** null when nobody is signed in (the guard is about to take the screen away). */
export function useCellarContext(): CellarContext | null {
  const result = getRuntime();
  const runtime = result.ok ? result.runtime : null;
  const { userId } = useSession(runtime?.session ?? null);
  const me = useMe(runtime, userId);
  const queryClient = useQueryClient();
  const writes = useMemo(
    () =>
      runtime && userId ? createCellarWrites({ api: runtime.api, queryClient, userId }) : null,
    [runtime, userId, queryClient],
  );
  if (!runtime || !userId || !writes) return null;
  const householdId = me.data?.activeHouseholdId ?? null;
  const householdName = me.data?.households.find((h) => h.id === householdId)?.name ?? null;
  return {
    runtime,
    userId,
    householdId,
    householdName,
    me,
    writes,
    scope: `${userId}:${householdId ?? "none"}`,
  };
}

/** How often a picture's header token is read again: well inside a token's life, renewed by the session. */
const TOKEN_EVERY_MS = 4 * 60_000;

/**
 * The access token for picture requests (image-source.ts). Read from the session manager, which renews it when
 * little time is left; read again every few minutes and when the app comes back to the foreground. Kept in this
 * screen's state only, never in the query cache, and gone with the screen. Without a connection there is none to be had:
 * then the pictures already seen are shown, without one; also while a page waits for its answer and there is no token yet.
 */
export function useAccessToken(session: SessionManager, userId: string): PictureToken | null {
  const readOnly = useReadOnly();
  const waits = usePageWaits();
  const [saved] = useState(() => savedPictures(userId));
  const [token, setToken] = useState<PictureToken | null>(null);
  useEffect(() => {
    let live = true;
    if (readOnly) return;
    const read = () =>
      session.accessToken().then(
        (value) => {
          // the person of this very token: a token that is no longer the session's, or someone else's, shows nothing
          const person = session.person(value);
          if (live) setToken(person === userId ? { value, person } : null);
        },
        () => live && setToken(null),
      );
    void read();
    const timer = setInterval(() => void read(), TOKEN_EVERY_MS);
    const foreground = AppState.addEventListener("change", (state) => {
      if (state === "active") void read();
    });
    return () => {
      live = false;
      clearInterval(timer);
      foreground.remove();
    };
  }, [session, userId, readOnly]);
  if (readOnly) return saved.person === userId ? saved : null;
  if (token) return token.person === userId ? token : null;
  return waits && saved.person === userId ? saved : null;
}

/** A write tried by the person (write.ts), as a screen holds it. */
export interface Write<R> {
  state: WriteState<R>;
  run: WriteRunner<R>["run"];
  reset: () => void;
}

/** A write tried by the person (write.ts), held in this screen's state. */
export function useWrite<R>(): Write<R> {
  const [state, setState] = useState<WriteState<R>>({ status: "idle" });
  const [runner] = useState(() => createWriteRunner<R>(setState));
  return useMemo(() => ({ state, run: runner.run, reset: runner.reset }), [state, runner]);
}

/** The bottles that left on this page and can be put back, each with an Undo of its own (undo.ts). */
export function useUndos<T extends { bottleId: string }, R>() {
  const [all, setAll] = useState<readonly UndoState<T, R>[]>([]);
  const [undos] = useState(() => new Undos<T, R>(setAll));
  return { all, undos };
}
