import type { Uncounted } from "@cellr/domain";

/**
 * The one plain line beside a total when prices in another currency were left out of it (the domain's money.ts:
 * amounts of different currencies are never added): "2 bottles priced in SEK are not included.", one sentence per
 * other currency. Null when nothing was left out, so a household with one currency sees nothing new.
 * `t` is the `common` namespace's translator.
 */
export function uncountedLine(
  uncounted: readonly Uncounted[] | undefined,
  t: (key: "uncountedPrices", values: { count: number; currency: string }) => string,
): string | null {
  if (!uncounted || uncounted.length === 0) return null;
  return uncounted
    .map((u) => t("uncountedPrices", { count: u.count, currency: u.currency }))
    .join(" ");
}
