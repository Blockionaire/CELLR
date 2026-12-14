import type { useTranslations } from "next-intl";
import {
  formatVintage,
  stockOutcome,
  type SommelierAnswer,
  type SommelierBottle,
} from "@cellr/domain";

/** The sommelier namespace's translator. */
type SommelierT = ReturnType<typeof useTranslations<"sommelier">>;

type Stock = NonNullable<SommelierAnswer["stock"]>;

/** A card's wine as the stock lines name it: producer, wine and vintage. */
export const stockWineName = (b: SommelierBottle) =>
  `${b.producer} ${b.wineName}${b.year === null ? "" : ` ${formatVintage(b.year)}`}`;

/** Bottles by size, in words: "1 magnum (150 cl), 2 × 75 cl". */
export const stockSizes = (
  formats: ReadonlyArray<{ ml: number; count: number }>,
  t: SommelierT,
): string =>
  formats
    .map((f) =>
      f.ml === 1500
        ? t("stock.size.magnum", { count: f.count })
        : f.ml === 375
          ? t("stock.size.half", { count: f.count })
          : f.ml === 750
            ? t("stock.size.standard", { count: f.count })
            : t("stock.size.other", { count: f.count, cl: f.ml / 10 }),
    )
    .join(", ");

/**
 * A wine's sizes and what they come to in 75 cl bottles, in one line; null when every bottle is 75 cl (then there
 * is nothing to convert). With a reserved bottle whose size is not recorded: the range, and the cautious number
 * counted with.
 */
export function stockSizesLine(w: NonNullable<Stock["wine"]>, t: SommelierT): string | null {
  if (!w.formats.some((f) => f.ml !== 750)) return null;
  // Three half bottles are 1.5 bottles of 75 cl, not 1.
  const standard = w.standardExact ?? w.standard;
  const least = w.standardFreeExact ?? w.standardFree;
  return w.standardFreeMax !== undefined
    ? // Which size is reserved is not recorded: the range, and the cautious number counted with.
      t("stock.sizesUnknown", {
        sizes: stockSizes(w.formats, t),
        standard,
        reserved: w.reserved,
        least,
        most: w.standardFreeMax,
      })
    : t("stock.sizes", { sizes: stockSizes(w.formats, t), standard, standardFree: least }) +
        (w.reservedFormats
          ? t("stock.reservedSizes", { sizes: stockSizes(w.reservedFormats, t) })
          : "");
}

/**
 * One wine's bottles in lines, as the app counted them (sommelier-stock.ts): what the cellar holds of it (reserved,
 * free to open), its sizes when not all are 75 cl, what the people named need and on which assumption, and whether
 * it is enough. Without a clear wine: the question asked back, naming the candidates, and the need alone.
 *
 * `possibly` (the interactive drawing, switch `sommelier_interactive`): short by the cautious count while the most
 * that may be free would do is said as "possibly short", the same choice the planner beside it words
 * (`stockOutcome`, the one place it is made). Without it the lines are exactly what they always were.
 */
export function stockLines(
  stock: Stock,
  bottles: readonly SommelierBottle[],
  t: SommelierT,
  options: { possibly?: boolean } = {},
): string[] {
  const lines: string[] = [];
  const name = (vintageId: string) => {
    const b = bottles.find((x) => x.vintageId === vintageId);
    return b ? stockWineName(b) : null;
  };
  const w = stock.wine;
  if (w) {
    lines.push(
      t("stock.have", {
        wine: name(w.vintageId) ?? "",
        bottles: w.bottles,
        reserved: w.reserved,
        free: w.free,
      }),
    );
    const sizes = stockSizesLine(w, t);
    if (sizes !== null) lines.push(sizes);
  } else {
    const names = stock.candidates.flatMap((id) => name(id) ?? []);
    const last = names.pop();
    if (stock.missing) lines.push(t("stock.missing"));
    else if (stock.orWholeCellar)
      lines.push(
        t("stock.orWholeCellar", {
          names:
            names.length > 0 && last ? `${names.join(", ")}${t("stock.or")}${last}` : (last ?? ""),
        }),
      );
    else if (stock.notOfKind)
      lines.push(t("stock.notOfKind", { names: [...names, ...(last ? [last] : [])].join(", ") }));
    else
      lines.push(
        t("stock.which", {
          count: last === undefined ? 0 : names.length + 1,
          names:
            last === undefined
              ? ""
              : names.length > 0
                ? `${names.join(", ")}${t("stock.or")}${last}`
                : last,
        }),
      );
  }
  const n = stock.need;
  if (n) {
    const glasses = n.basis === "rule" ? Math.round(n.glassesEach * 2) / 2 : n.glassesEach;
    lines.push(
      t("stock.need", {
        guests: n.guests,
        gathering: t(`quantity.gathering.${n.gathering}`),
        bottles: n.bottles,
        assumption: t(`stock.assumption.${n.basis}`, { glasses, perBottle: n.glassesPerBottle }),
      }),
    );
  }
  if (stock.peopleOutOfRange !== undefined)
    lines.push(t("stock.outOfRange", { people: stock.peopleOutOfRange }));
  const e = stock.enough;
  // Decided once, by the domain's one choice; worded "possibly short" only in the interactive drawing.
  const outcome = w && n && e && options.possibly ? stockOutcome(w, n) : null;
  if (w && n && outcome?.outcome === "possiblyShort")
    lines.push(
      t("stock.possiblyShort", {
        short: outcome.short,
        free: w.standardFreeExact ?? w.standardFree,
        most: w.standardFreeMax ?? w.standardFree,
        needed: n.bottles,
      }),
    );
  else if (w && n && e)
    lines.push(
      t(`stock.${e.verdict}`, {
        short: e.short,
        spare: e.spare,
        free: w.standardFreeExact ?? w.standardFree,
        needed: n.bottles,
      }),
    );
  // Short: what can be done, without naming a wine the app has not counted.
  if (w && n && e?.verdict === "short") lines.push(t("stock.closeShort"));
  return lines;
}

/**
 * How `stockLines` ends, for the compact drawing (StockWords): how many of its last lines are the conclusion (the
 * verdict, and after a shortage what can be done), whether that conclusion is a shortage (short, or possibly short),
 * and whether its second line is the reservation of unknown size. The same choices as `stockLines`, in the same
 * order, so the drawing never has to read the words.
 */
export function stockConclusion(
  stock: Stock,
  options: { possibly?: boolean } = {},
): { lines: number; short: boolean; reservedUnknown: boolean } {
  const w = stock.wine;
  const n = stock.need;
  const e = stock.enough;
  if (!(w && n && e))
    return { lines: 0, short: false, reservedUnknown: w?.standardFreeMax !== undefined };
  const possiblyShort = options.possibly === true && stockOutcome(w, n).outcome === "possiblyShort";
  return {
    lines: e.verdict === "short" ? 2 : 1,
    short: e.verdict === "short" || possiblyShort,
    reservedUnknown: w.standardFreeMax !== undefined && w.formats.some((f) => f.ml !== 750),
  };
}
