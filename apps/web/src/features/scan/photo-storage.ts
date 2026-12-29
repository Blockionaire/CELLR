"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { api } from "@/lib/api";

/** What `GET /images/storage` answers (server/images/service.ts, PhotoStorage). */
export interface PhotoStorageView {
  state: "ok" | "notice" | "full" | "unknown";
  usedBytes: number | null;
  limitBytes: number;
}

const PHOTO_STORAGE_KEY = ["photo-storage"] as const;

/** At most one fresh count per this many ms, however many photos are kept meanwhile. */
export const PHOTO_STORAGE_REFRESH_MS = 30_000;

/**
 * The household's label-photo storage, asked when the scanner opens and again after photos were kept (`refresh`).
 * Only for a notice: the server checks every photo itself. A server that does not answer is no notice.
 */
export function usePhotoStorage() {
  return useQuery({
    queryKey: PHOTO_STORAGE_KEY,
    queryFn: () => api.get<PhotoStorageView>("/images/storage"),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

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

/** Asks for a fresh count after photos were kept (a scan read, a batch's photo read), throttled. */
export function useRefreshPhotoStorage(): () => void {
  const client = useQueryClient();
  const throttled = useRef<ReturnType<typeof throttle> | null>(null);
  useEffect(() => {
    const t = throttle(
      () => void client.invalidateQueries({ queryKey: PHOTO_STORAGE_KEY }),
      PHOTO_STORAGE_REFRESH_MS,
    );
    throttled.current = t;
    return () => t.cancel();
  }, [client]);
  return useCallback(() => throttled.current?.call(), []);
}

/** The share used, in whole percent rounded down (so 80% shows only from 80%), or null when unknown. */
export const usedPercent = (s: PhotoStorageView): number | null =>
  s.usedBytes === null || s.limitBytes <= 0
    ? null
    : Math.min(100, Math.floor((s.usedBytes / s.limitBytes) * 100));
