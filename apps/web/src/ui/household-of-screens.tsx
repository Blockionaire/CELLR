"use client";

import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { bindClientHousehold } from "@/lib/api";

/**
 * THE HOUSEHOLD THIS TAB'S SCREENS SHOW (R-NAT-7, packages/domain/src/client-household.ts). Rendered by the signed-in
 * layout with the household it was rendered for: while it is mounted, every write into the household names that one
 * (`x-cellr-household`, lib/api.ts). When the server answers that it is no longer the active one (switched in
 * another tab or on the phone), `watchHousehold` reads the household again: `GET /me` and the server-rendered page
 * (`router.refresh()`, which keeps what was typed in a form and the screens' own state; the layout then renders
 * this again with the active household, and the scan page moves to that household's batch in the same render).
 * Nothing is sent again by itself, and the page is not reloaded: a reload is only for another person (session-watch).
 */
export function HouseholdOfScreens({ householdId }: { householdId: string | null }) {
  const client = useQueryClient();
  const router = useRouter();
  useEffect(
    () => watchHousehold(householdId, { client, refresh: () => router.refresh() }),
    [householdId, client, router],
  );
  return null;
}

/**
 * Binds the household header to `householdId` and the 409 for another household to one reading again. Several
 * refusals at once (a batch of photos) read it again once; the next binding (the page rendered again) starts afresh,
 * and so does a refusal after `AGAIN_AFTER_MS` (the page rendered with the same household, say). Returns the unbinding.
 */
export function watchHousehold(
  householdId: string | null,
  deps: { client: QueryClient; refresh: () => void },
): () => void {
  let reading = false;
  return bindClientHousehold(
    () => householdId,
    () => {
      if (reading) return;
      reading = true;
      setTimeout(() => (reading = false), AGAIN_AFTER_MS);
      void deps.client.invalidateQueries({ queryKey: ["me"] });
      deps.refresh();
    },
  );
}

/** How long one reading again covers the refusals that follow it. */
export const AGAIN_AFTER_MS = 2_000;
