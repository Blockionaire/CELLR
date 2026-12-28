"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { api } from "@/lib/api";

export interface ContributionView {
  mode: "off" | "opt_out" | "opt_in";
  contribute: boolean | null;
  active: boolean;
}

export const useContribution = () =>
  useQuery({
    queryKey: ["catalog-contribution"],
    queryFn: () => api.get<ContributionView>("/catalog-contribution"),
    staleTime: 60_000,
  });

/**
 * The choice could not be read. Counted, not `isError`: that is reset while the read is tried again, and what is said
 * about it would be gone until the answer.
 */
export const isUnread = (
  status: Pick<ReturnType<typeof useContribution>, "data" | "errorUpdateCount">,
): boolean => status.data === undefined && status.errorUpdateCount > 0;

/**
 * Said plainly while this person's wines help the shared list: on the scan screen, next to "nothing else is shared", and
 * at the last step of adding by hand. When that could not be read, it says so rather than nothing.
 */
export function CatalogNote({ by }: { by: "scan" | "hand" }) {
  const t = useTranslations("profile.catalog");
  const status = useContribution();
  const unread = isUnread(status);
  if (!unread && !status.data?.active) return null;
  return (
    <p className="text-center text-caption text-ink-3" data-testid="catalog-note">
      {unread ? t("unknownNote") : by === "scan" ? t("scanNote") : t("addNote")}
    </p>
  );
}
