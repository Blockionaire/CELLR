import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { photoStorageKey } from "../../api/keys";

/** At most one fresh count per this many ms, however many photos are kept meanwhile (the web's same rule). */
export const PHOTO_STORAGE_REFRESH_MS = 30_000;

/**
 * A call that runs `run` at most once per `everyMs`: the first at once, later ones once the time has passed, and
 * calls in between fold into that one. `cancel` drops a call still waiting.
 */
export function throttle(
  run: () => void,
  everyMs: number,
  now: () => number = Date.now,
): { call: () => void; cancel: () => void } {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const fire = () => {
    timer = null;
    last = now();
    run();
  };
  return {
    call() {
      if (timer !== null) return;
      const wait = last + everyMs - now();
      if (wait <= 0) fire();
      else timer = setTimeout(fire, wait);
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

/** Asks for a fresh count of the household's photos after some were kept (a scan or a batch photo read), throttled. */
export function useRefreshPhotoStorage(userId: string, householdId: string | null): () => void {
  const client = useQueryClient();
  const throttled = useRef<ReturnType<typeof throttle> | null>(null);
  useEffect(() => {
    if (householdId === null) return;
    const t = throttle(
      () => void client.invalidateQueries({ queryKey: photoStorageKey(userId, householdId) }),
      PHOTO_STORAGE_REFRESH_MS,
    );
    throttled.current = t;
    return () => {
      t.cancel();
      throttled.current = null;
    };
  }, [client, userId, householdId]);
  return useCallback(() => throttled.current?.call(), []);
}
