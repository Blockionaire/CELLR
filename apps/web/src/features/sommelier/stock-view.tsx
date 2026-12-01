"use client";

import { useTranslations } from "next-intl";
import type { SommelierAnswer, SommelierBottle } from "@cellr/domain";
import { stockLines } from "./stock-lines";

/**
 * One wine's bottles, counted by the app, under the sommelier's words: what the cellar holds of it, what the people
 * named need (with the assumption it rests on) and whether it is enough. A small, quiet box like the guests' count.
 */
export function StockView({
  stock,
  bottles,
}: {
  stock: NonNullable<SommelierAnswer["stock"]>;
  bottles: readonly SommelierBottle[];
}) {
  const t = useTranslations("sommelier");
  const lines = stockLines(stock, bottles, t);
  return (
    <section
      className="min-w-0 rounded-card bg-raised px-4 py-3 text-small text-ink-2 break-words"
      data-testid="stock"
      data-verdict={stock.enough?.verdict ?? ""}
      aria-label={t("stock.label")}
    >
      <ul className="flex flex-col gap-0.5">
        {lines.map((line, n) => (
          <li key={n} className={n === 0 ? "text-ink tnum" : "tnum"}>
            {line}
          </li>
        ))}
      </ul>
    </section>
  );
}
