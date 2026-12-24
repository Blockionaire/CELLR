"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { BlocksView, ContentReport } from "@cellr/domain";
import { api } from "@/lib/api";
import { useToast } from "@/ui/toast";
import { recommendationsKey, sharingKey, useFriendsMutation } from "./hooks";

/**
 * Apart from `hooks.ts`, which Home and the page of a wine load as well: the texts of these hooks ("safety") then
 * travel with the friends pages only (i18n/client-messages.ts).
 */
export const blocksKey = ["blocks"] as const;

/** Whom I block, and whether blocking and reporting are there at all (`ready`). */
export function useBlocks() {
  return useQuery({ queryKey: blocksKey, queryFn: () => api.get<BlocksView>("/blocks") });
}

/** Block or unblock: what I share, my recommendations and the list of blocked people change with it. */
export function useSetBlock() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const t = useTranslations("safety");
  return useFriendsMutation(
    (input: { userId: string; block: boolean }) =>
      input.block
        ? api.post("/blocks", { userId: input.userId })
        : api.delete(`/blocks/${input.userId}`),
    (_, input) => {
      toast.show(input.block ? t("blocked") : t("unblocked"));
      for (const queryKey of [blocksKey, sharingKey, recommendationsKey])
        void queryClient.invalidateQueries({ queryKey });
    },
  );
}

export function useReport() {
  const toast = useToast();
  const t = useTranslations("safety");
  return useFriendsMutation(
    (input: ContentReport) => api.post("/reports", input),
    () => toast.show(t("reported")),
  );
}
