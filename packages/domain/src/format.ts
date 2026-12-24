/**
 * Money and calendar days as a person reads them, the same on every client. The web wraps these in `useMoney` and
 * `useDay` (apps/web/src/features/cellar/bottle-bits.tsx), which only add the viewer's locale.
 */

/** Money in the household's currency, in the viewer's number format ("€ 24,50"). EUR when the currency is unknown. */
export function formatMoney(cents: number, currency: string | null, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currency ?? "EUR",
    }).format(cents / 100);
  } catch {
    return (cents / 100).toFixed(2);
  }
}

/** "€18": a rough amount, in whole units, for words like "about". */
export function formatRoughMoney(cents: number, currency: string, locale: string): string {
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

/**
 * "12 Oct 2026" from a calendar day ("2026-10-12") or a timestamp, without shifting across time zones: the day is
 * read in UTC. Throws a RangeError for a string that is not a date, as `Intl.DateTimeFormat` does.
 */
export function formatDay(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
}

/**
 * The day it was for the person who reads it when something happened, in their device's own time zone: what was looked up
 * just now was looked up today. For a moment only; a calendar day stays itself, as in `formatDay`.
 */
export const formatOwnDay = (iso: string, locale: string): string =>
  iso.length === 10
    ? formatDay(iso, locale)
    : new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(
        new Date(iso),
      );
