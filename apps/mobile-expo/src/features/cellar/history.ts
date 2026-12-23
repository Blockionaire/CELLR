import type { HistoryItem } from "@cellr/domain";

/**
 * History as the web's page shows it (apps/web/src/features/history/history-screen.tsx): grouped by month, newest
 * first, as the server sends them; each line says what happened and on which day. Dates are read in UTC, as the
 * server writes them, so a bottle opened late in the evening does not move to the next day.
 */
export function monthLabel(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}

export function dayLabel(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(iso));
}

export interface MonthGroup {
  /** "December 2026" / "december 2026": also the group's key. */
  title: string;
  items: HistoryItem[];
}

/** The items by month, in the order they came (newest first); a month never appears twice. */
export function byMonth(items: readonly HistoryItem[], locale: string): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const item of items) {
    const title = monthLabel(item.at, locale);
    const group = groups.find((g) => g.title === title);
    if (group) group.items.push(item);
    else groups.push({ title, items: [item] });
  }
  return groups;
}
