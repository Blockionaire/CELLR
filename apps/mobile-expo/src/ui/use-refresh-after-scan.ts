import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import type { ScanStore } from "../scan/store";

/**
 * A bottle saved or placed by the scanner changes what the cellar and the places show. Used by the cellar screen,
 * which stays mounted under the scanner, so this also runs when a save finishes after the scanner was left.
 */
export function useRefreshAfterScan(scans: ScanStore, userId: string): void {
  const queryClient = useQueryClient();
  const draft = useSyncExternalStore(scans.subscribe, scans.get);
  const mine = draft?.userId === userId ? draft : null;
  const savedId = mine?.saved?.bottleIds[0] ?? null;
  const placedAt = mine?.placed ? `${mine.placed.spot.row}:${mine.placed.spot.col}` : null;
  useEffect(() => {
    if (savedId === null) return;
    void queryClient.invalidateQueries({ queryKey: ["cellar", userId] });
    void queryClient.invalidateQueries({ queryKey: ["racks", userId] });
  }, [queryClient, userId, savedId, placedAt]);
}
