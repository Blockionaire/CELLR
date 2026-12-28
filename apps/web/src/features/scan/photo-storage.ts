"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

/** What `GET /images/storage` answers (server/images/service.ts, PhotoStorage). */
export interface PhotoStorageView {
  state: "ok" | "notice" | "full" | "unknown";
  usedBytes: number | null;
  limitBytes: number;
}

const PHOTO_STORAGE_KEY = ["photo-storage"] as const;

/**
 * The household's label-photo storage, asked once when the scanner opens (and again after five minutes). Only for a
 * notice: the server checks every photo itself. A server that does not answer is no notice.
 */
export function usePhotoStorage() {
  return useQuery({
    queryKey: PHOTO_STORAGE_KEY,
    queryFn: () => api.get<PhotoStorageView>("/images/storage"),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** The share used, in whole percent rounded down (so 80% shows only from 80%), or null when unknown. */
export const usedPercent = (s: PhotoStorageView): number | null =>
  s.usedBytes === null || s.limitBytes <= 0
    ? null
    : Math.min(100, Math.floor((s.usedBytes / s.limitBytes) * 100));
