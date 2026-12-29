import { formatVintage, STANDARD_BOTTLE_ML, vintageBars, type CellarFigures } from "@cellr/domain";
import type { Translate } from "../places/copy";
import { leftOutWords, wholeMoney } from "./copy";

/**
 * THE WORDS OF THE CELLAR'S OTHER FIGURES (the domain's cellar-figures.ts): litres, prices, years of buying, pace and
 * vintages. Every figure says what it leaves out, a sentence each. Checked in both languages by figures-copy.test.ts.
 */
const key = (name: string) => `mobile.mine.insights.figures.${name}`;

const number = (n: number, locale: string, digits = 1) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);

/** Why bottles are not in a figure, as the domain counts them. */
type Without = Partial<Record<"otherSizes" | "noPrice" | "noDate" | "otherCurrency", number>>;

/** What a figure of prices leaves out, a sentence each; empty when every bottle counts. */
export const withoutWords = (t: Translate, without: Without): string[] =>
  (["otherSizes", "noPrice", "noDate", "otherCurrency"] as const).flatMap((why) => {
    const count = without[why] ?? 0;
    return count > 0 ? [t(key(`without.${why}`), { count })] : [];
  });

/** "13.5 litres" (a bottle is 0.75), and how many bottles of another size are in it. */
export function volumeWords(
  t: Translate,
  { ml, otherSizes }: CellarFigures["volume"],
  locale: string,
): { value: string; note: string | undefined } {
  return {
    value: number(ml / 1000, locale, 2),
    note: otherSizes > 0 ? t(key("otherSizesCounted"), { count: otherSizes }) : undefined,
  };
}

export interface BandRow {
  key: string;
  label: string;
  count: number;
}

/** The price bands in words: "Under €10", "€10 to €20", "€120 and more". */
export const bandRows = (
  t: Translate,
  bands: CellarFigures["prices"]["bands"],
  currency: string,
  locale: string,
): BandRow[] =>
  bands.map(({ fromCents, belowCents, count }) => {
    const from = wholeMoney(fromCents, currency, locale);
    const below = belowCents === null ? "" : wholeMoney(belowCents, currency, locale);
    return {
      key: String(fromCents),
      label:
        belowCents === null
          ? t(key("bandFrom"), { from })
          : fromCents === 0
            ? t(key("bandBelow"), { below })
            : t(key("band"), { from, below }),
      count,
    };
  });

export interface StandOutRow {
  key: "worth" | "cost";
  vintageId: string;
  title: string;
  wine: string;
  amount: string;
  /** What kind of price it is: one's own value, an estimate, or what was paid. Null: not known here. */
  source: string | null;
  without: string[];
}

/** The bottle worth most and the one that cost most: two questions, as a price paid is never a worth. */
export function standOutRows(
  t: Translate,
  { worthMost, costMost }: Pick<CellarFigures, "worthMost" | "costMost">,
  currency: string,
  locale: string,
  /** Whether a wine's value is the household's own; undefined while the cellar is not at hand. */
  ownValue: (vintageId: string) => boolean | undefined = () => undefined,
): StandOutRow[] {
  const row = (
    which: StandOutRow["key"],
    bottle: NonNullable<CellarFigures["costMost"] | CellarFigures["worthMost"]>,
    source: string | null,
    without: string[],
  ): StandOutRow => ({
    key: which,
    vintageId: bottle.vintageId,
    title: t(key(which === "worth" ? "worthMost" : "costMost")),
    wine: [
      bottle.producer,
      bottle.wineName,
      formatVintage(bottle.year),
      bottle.ml === STANDARD_BOTTLE_ML ? null : `${number(bottle.ml / 1000, locale, 3)} l`,
    ]
      .filter((part) => part !== null && part !== "")
      .join(" · "),
    amount: wholeMoney(bottle.cents, currency, locale),
    source,
    without,
  });
  const own = worthMost ? ownValue(worthMost.vintageId) : undefined;
  const worthFrom = own === undefined ? null : t(key(own ? "fromOwn" : "fromEstimate"));
  return [
    ...(worthMost ? [row("worth", worthMost, worthFrom, leftOutWords(t, worthMost))] : []),
    ...(costMost ? [row("cost", costMost, t(key("fromPaid")), withoutWords(t, costMost))] : []),
  ];
}

export interface YearRow {
  key: string;
  label: string;
  value: number;
  text: string;
}

/** What was spent per year, this year first, and what came before the years shown as one row at the end. */
export function yearRows(
  t: Translate,
  { years, earlier }: CellarFigures["spending"],
  currency: string,
  locale: string,
): YearRow[] {
  const text = (cents: number) => wholeMoney(cents, currency, locale);
  return [
    ...[...years].reverse().map(({ year, cents }) => ({
      key: String(year),
      label: String(year),
      value: cents,
      text: text(cents),
    })),
    ...(earlier.bottles > 0
      ? [
          {
            key: "earlier",
            label: t(key("earlier"), { year: years[0]!.year }),
            value: earlier.cents,
            text: text(earlier.cents),
          },
        ]
      : []),
  ];
}

/** How fast bottles are opened, and how long the cellar lasts at that pace, or what it takes to say so. */
export function paceWords(
  t: Translate,
  { opened, months, perMonth, lastsYears }: CellarFigures["pace"],
  locale: string,
): { pace: string | null; lasts: string } {
  // under a month the pace is that of a whole one (the domain's `perMonth`)
  const over = Math.max(1, months);
  return {
    pace:
      opened > 0
        ? t(key("pace"), { perMonth: number(perMonth, locale), count: opened, months: over })
        : null,
    lasts:
      lastsYears === null
        ? t(key("tooEarly"))
        : lastsYears > 50
          ? t(key("lastsLong"))
          : lastsYears < 1
            ? t(key("lastsMonths"), { count: Math.max(1, Math.round(lastsYears * 12)) })
            : t(key("lastsYears"), {
                // as it is said, so that 1.02 is "1 year"
                count:
                  lastsYears < 9.95 ? Math.round(lastsYears * 10) / 10 : Math.round(lastsYears),
              }),
  };
}

/** Bottles per vintage year, or per five years when there are many, oldest first, with those without a year last. */
export const vintageRows = (
  t: Translate,
  { years, none }: CellarFigures["vintages"],
): BandRow[] => [
  ...vintageBars(years).map(({ from, until, count }) => ({
    key: String(from),
    label: from === until ? String(from) : `${from}–${until}`,
    count,
  })),
  ...(none > 0 ? [{ key: "nv", label: t("cellarFilters.bands.nv"), count: none }] : []),
];
