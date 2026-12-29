"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { formatVintage, haveIt, wineYearsOf, type CellarView, type HaveIt } from "@cellr/domain";
import { api } from "@/lib/api";
import { cellarKey } from "./hooks";

const NONE: CellarView["items"] = [];
const YEARS_SHOWN = 6;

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
  const list = (of: readonly (number | null)[]) =>
    of.slice(0, YEARS_SHOWN).map(formatVintage).join(", ") + (of.length > YEARS_SHOWN ? ", …" : "");
  const say = (have: HaveIt | null): string | null =>
    have === null
      ? null
      : have.kind === "same"
        ? t("same", { year: formatVintage(have.year), count: have.bottles })
        : have.kind === "other"
          ? t("other", { year: formatVintage(have.year), years: list(have.years) })
          : t("unknown", { years: list(have.years) });
  return {
    years,
    /** In words; null when there is none of it. `short`: only which years there are, for a line in a list. */
    textOf: (wineId: string, year: number | null | undefined, short = false) => {
      const have = haveIt(years, wineId, year);
      return say(have?.kind === "other" && short ? { kind: "unknown", years: have.years } : have);
    },
    isOther: (wineId: string, year: number | null | undefined) =>
      haveIt(years, wineId, year)?.kind === "other",
  };
}
