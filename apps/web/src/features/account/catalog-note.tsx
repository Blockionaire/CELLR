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
 * Said plainly while this person's wines help the shared list: on the scan screen, next to "nothing else is shared", and
 * at the last step of adding by hand. When that could not be read, it says so rather than nothing.
 */
export function CatalogNote({ by }: { by: "scan" | "hand" }) {
  const t = useTranslations("profile.catalog");
  const status = useContribution();
  const known = status.data !== undefined;
  if (known ? !status.data.active : !status.isError) return null;
  return (
    <p className="text-center text-caption text-ink-3" data-testid="catalog-note">
      {!known ? t("unknownNote") : by === "scan" ? t("scanNote") : t("addNote")}
    </p>
  );
}
