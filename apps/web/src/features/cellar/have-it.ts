"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { haveIt, wineYearsOf, yearsSaid, type CellarView, type HaveIt } from "@cellr/domain";
import { api } from "@/lib/api";
import { cellarKey } from "./hooks";

const NONE: CellarView["items"] = [];

/**
 * Which years of a suggested wine are in the cellar beside the bottle in hand ("You have this wine, from 2016"), from the
 * same cellar list the rest of the app uses. Until that has loaded nothing is said, rather than something wrong.
 */
export function useHaveIt() {
  const t = useTranslations("scan.have");
  const cellar = useQuery({
    queryKey: cellarKey,
    queryFn: () => api.get<CellarView>("/cellar"),
  });
  const items = cellar.data?.items ?? NONE;
  const years = useMemo(() => wineYearsOf(items), [items]);
  const say = (have: HaveIt | null): string | null => {
    if (have === null) return null;
    const from = t("from", yearsSaid(have.kind === "same" ? [have.year] : have.years));
    if (have.kind === "same") return t("same", { from, count: have.bottles });
    return have.kind === "other"
      ? t("other", { from, year: have.year === null ? "none" : String(have.year) })
      : t("unknown", { from });
  };
  return {
    years,
    /**
     * In words; null when there is none of it. `short`: only which years there are, for a line in a list. `asked`: it is
     * not known to be this wine (`isAsked`), so which years of it there are, and whether it is the same.
     */
    textOf: (
      wineId: string,
      year: number | null | undefined,
      how: "full" | "short" | "asked" = "full",
    ) => {
      const have = haveIt(years, wineId, how === "asked" ? undefined : year);
      if (how === "asked" && have?.kind === "unknown")
        return t("ask", { from: t("from", yearsSaid(have.years)) });
      return say(
        have?.kind === "other" && how === "short" ? { kind: "unknown", years: have.years } : have,
      );
    },
    isOther: (wineId: string, year: number | null | undefined) =>
      haveIt(years, wineId, year)?.kind === "other",
  };
}
