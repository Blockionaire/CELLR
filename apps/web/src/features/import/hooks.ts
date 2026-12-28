"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ImportRequest } from "@cellr/domain";
import { track } from "@/lib/analytics";
import { sendImport } from "./review";

/**
 * Sends a (slimmed) Wijnkelder backup. A dry run only reports; the real thing writes, after which every
 * list that shows the cellar is stale. `household`: the one the file was reviewed for (review.ts).
 */
export function useImportWijnkelder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ household, ...input }: ImportRequest & { household: string | null }) =>
      sendImport(input, household),
    onSuccess: async (outcome) => {
      if (!outcome.committed) return;
      track("import_completed");
      await queryClient.invalidateQueries();
    },
  });
}
