import { latestVintage, MAX_BOTTLES_PER_ADD, parseMoneyToCents, todayLocal } from "@cellr/domain";

/**
 * THE BOTTLES' DETAILS as the add-by-hand form holds them (text, as typed), and the checks before anything is sent:
 * the web's own rules (apps/web/src/features/cellar/bottle-details.tsx) on the domain's schema
 * (`AddBottlesSchema`): a vintage from 1800 until now or NV, 1 to MAX_BOTTLES_PER_ADD bottles, a price per bottle that
 * reads as money (blank: none), a purchase date that is a real day and not in the future (blank: none).
 */

export interface DetailsText {
  year: string;
  /** Non-vintage: the year is ignored. */
  nv: boolean;
  quantity: number;
  price: string;
  /** YYYY-MM-DD, or blank. */
  date: string;
}

export interface Details {
  year: number | null;
  quantity: number;
  priceCents: number | null;
  purchasedAt: string | null;
}

export type DetailsProblem = "year" | "quantity" | "price" | "date";

export const EMPTY_DETAILS: DetailsText = { year: "", nv: false, quantity: 1, price: "", date: "" };

/** What was filled in before, as the form has it: the vintage is asked elsewhere (the review). */
export const detailsOf = (known: Omit<Details, "year"> | undefined): DetailsText => ({
  year: "",
  nv: true,
  quantity: known?.quantity ?? 1,
  price: known?.priceCents == null ? "" : (known.priceCents / 100).toFixed(2),
  date: known?.purchasedAt ?? "",
});

/** The vintage typed: a year from 1800 until now, null for NV, undefined when it is neither (yet). */
export function parseYear(text: string, nv: boolean): number | null | undefined {
  if (nv) return null;
  const trimmed = text.trim();
  if (!/^\d{4}$/.test(trimmed)) return undefined;
  const year = Number(trimmed);
  return year >= 1800 && year <= latestVintage() ? year : undefined;
}

/** The vintage as far as it can be checked: one still to come as typed, so that it is said, else as `parseYear`. */
export function typedYear(text: string, nv: boolean): number | null | undefined {
  const typed = text.trim();
  return !nv && /^\d{4}$/.test(typed) && Number(typed) > latestVintage()
    ? Number(typed)
    : parseYear(text, nv);
}

/** A purchase date: a real calendar day, not after `today`. Blank is none (null); anything else is undefined. */
export function parseDate(text: string, today: string = todayLocal()): string | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return undefined;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const day = new Date(Date.UTC(y, m - 1, d));
  const real = day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d;
  return real && y >= 1900 && trimmed <= today ? trimmed : undefined;
}

/** One more or one fewer, never outside what the server takes. */
export const clampQuantity = (n: number): number =>
  Math.min(MAX_BOTTLES_PER_ADD, Math.max(1, Math.round(Number.isFinite(n) ? n : 1)));

/** The details to send, or the first thing that is wrong, in the order of the form. */
export function checkDetails(
  text: DetailsText,
  today: string = todayLocal(),
): { ok: true; details: Details } | { ok: false; problem: DetailsProblem } {
  const year = parseYear(text.year, text.nv);
  if (year === undefined) return { ok: false, problem: "year" };
  if (!Number.isInteger(text.quantity) || text.quantity < 1 || text.quantity > MAX_BOTTLES_PER_ADD)
    return { ok: false, problem: "quantity" };
  const priceCents = parseMoneyToCents(text.price);
  if (priceCents === undefined) return { ok: false, problem: "price" };
  const purchasedAt = parseDate(text.date, today);
  if (purchasedAt === undefined) return { ok: false, problem: "date" };
  return { ok: true, details: { year, quantity: text.quantity, priceCents, purchasedAt } };
}
