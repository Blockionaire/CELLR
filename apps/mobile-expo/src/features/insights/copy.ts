import {
  countryName,
  formatDay,
  moneyComparison,
  placeLine,
  type CellarItem,
  type LeftOut,
  type PriceLine,
  type StatsView,
  type Uncounted,
} from "@cellr/domain";
import { clockTime } from "../add/copy";
import { shownOf } from "../cellar/list";
import type { Translate } from "../places/copy";

/** INSIGHTS' WORDS that are built from data, checked in both languages by copy.test.ts. */

/**
 * The one plain line beside a total when prices in another currency were left out of it, as on the web (the
 * domain's money.ts: amounts of different currencies are never added): "2 bottles priced in SEK are not included.",
 * one sentence per other currency. Null when nothing was left out, so a household with one currency sees nothing new.
 */
export function uncountedLine(
  t: Translate,
  uncounted: readonly Uncounted[] | undefined,
): string | null {
  if (!uncounted || uncounted.length === 0) return null;
  return uncounted
    .map((u) => t("common.uncountedPrices", { count: u.count, currency: u.currency }))
    .join(" ");
}

/** A line about the missing prices (the domain's `priceCard`), in the web's words. */
export function priceLine(t: Translate, { key, values, until }: PriceLine, locale: string): string {
  return t(`prices.${key}`, {
    ...values,
    ...(until ? { day: formatDay(until, locale), time: clockTime(Date.parse(until), locale) } : {}),
  });
}

/** Whole units, as the web's page writes amounts ("€1,240"). */
export function wholeMoney(cents: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(cents / 100);
  } catch {
    return String(Math.round(cents / 100));
  }
}

const dayOne = (month: string) => new Date(`${month}-01T00:00:00Z`);

/** "Dec". */
export const shortMonth = (month: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(dayOne(month));

/** "Dec 26". */
export const monthAndYear = (month: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { month: "short", year: "2-digit", timeZone: "UTC" }).format(
    dayOne(month),
  );

/** "+12.4%", "−3%": the sign is put there by hand, as Hermes may not know `signDisplay`. */
export function gainPercent(share: number, locale: string): string {
  const digits = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(Math.abs(share));
  const rounded = Math.round(share * 1000);
  return rounded > 0 ? `+${digits}` : rounded < 0 ? `−${digits}` : digits;
}

export interface MoneyWords {
  worth: string | null;
  spent: string | null;
  /** What it is worth against what was paid, or why that cannot be said. */
  note: string;
  tone: "ok" | "danger" | "ink2";
  /** The gain as a share of what was paid, only over the very same bottles. */
  gain: string | null;
  /** The two totals may stand side by side as bars. */
  comparable: boolean;
  /** The bottles the worth leaves out; empty when it covers them all, or when nothing is worth anything yet. */
  leftOut: string[];
}

/** What a total of worth leaves out, a sentence each: nothing is left out in silence. The web says the same words. */
export const leftOutWords = (t: Translate, leftOut: LeftOut | null | undefined): string[] => [
  ...(leftOut && leftOut.unknown > 0
    ? [t("insightsPage.withoutValue", { count: leftOut.unknown })]
    : []),
  ...(leftOut && leftOut.otherCurrency > 0
    ? [t("insightsPage.withoutOtherCurrency", { count: leftOut.otherCurrency })]
    : []),
];

/**
 * What a total of worth is made of: the household's own values, looked-up ones and the AI's estimates, or both kinds,
 * and where each one's source and date are. Those are not in the answers a total is made from, only on a wine's page.
 */
export function basisWords(
  t: Translate,
  counted: { own: number; estimated: number } | null,
): string | null {
  if (!counted || counted.own + counted.estimated === 0) return null;
  const { own, estimated } = counted;
  if (estimated === 0) return t("mobile.cellar.basis.own");
  return `${own === 0 ? t("mobile.cellar.basis.estimates") : t("mobile.cellar.basis.both", { own, estimated })} ${t("mobile.cellar.basis.where")}`;
}

/**
 * Whose values Insights' total is made of. The total is `GET /stats`, whose values they are only `GET /cellar`, and
 * the two were asked for at two moments: a bottle added or a value changed in between is in one and not in the other.
 * So they are shown as one only when both count the very same bottles at the very same worth; otherwise null.
 */
export function basisOfTotal(
  money: Pick<StatsView["money"], "worthCents" | "valuedCount">,
  items: readonly CellarItem[] | null,
): { own: number; estimated: number } | null {
  if (!items || items.length === 0) return null;
  const { worth, basis } = shownOf(items);
  if (!worth || !basis || worth.cents !== money.worthCents) return null;
  return basis.own + basis.estimated === money.valuedCount ? basis : null;
}

export function moneyWords(t: Translate, stats: StatsView, locale: string): MoneyWords {
  const { money: m, currency } = stats;
  const money = (cents: number) => wholeMoney(cents, currency, locale);
  const { comparable, gainShare } = moneyComparison(m);
  const note =
    m.worthCents === null
      ? t("mobile.mine.insights.noValues")
      : m.gainCents === null
        ? t("insightsPage.valuedNote", { count: m.valuedCount, total: stats.bottleCount })
        : t(m.gainCents >= 0 ? "insightsPage.gainNote" : "insightsPage.lossNote", {
            amount: money(Math.abs(m.gainCents)),
            count: m.comparedCount,
          });
  return {
    worth: m.worthCents === null ? null : money(m.worthCents),
    spent: m.spentCents === null ? null : money(m.spentCents),
    note,
    tone: m.gainCents === null ? "ink2" : m.gainCents < 0 ? "danger" : "ok",
    gain: gainShare === null ? null : gainPercent(gainShare, locale),
    comparable,
    leftOut: m.worthCents === null ? [] : leftOutWords(t, m.leftOut),
  };
}

/** "France", or "Not known". */
export const countryLabel = (t: Translate, key: string, locale: string): string =>
  key === "unknown" ? t("insightsPage.unknown") : (countryName(key, locale) ?? key);

/** "Bourgogne, France" from the server's "Bourgogne|FR". */
export function regionLabel(key: string, locale: string): string {
  const [name, code] = key.split("|");
  return placeLine(name ?? key, code ?? null, locale);
}

/** "2010s", "Before 1960", "NV". */
export const decadeLabel = (t: Translate, key: string): string =>
  key === "nv" ? t("cellarFilters.bands.nv") : key === "older" ? t("insightsPage.before1960") : key;

/** "bottle", "bottles": the word under a number that stands above it. */
export const bottlesWord = (t: Translate, count: number): string =>
  t("mobile.mine.insights.bottlesWord", { count });

/** A share in whole percents, "40%". */
export const percentOf = (count: number, total: number): string =>
  `${total > 0 ? Math.round((count / total) * 100) : 0}%`;
