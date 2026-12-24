import { WINES } from "./wines";

/** A price to compare with: read on a shop's own page, for this wine and vintage in 75 cl. README.md says by whom. */
export interface Reference {
  eur: number;
  /** The shop's page it was read on. */
  page: string;
  /** The day it was read (YYYY-MM-DD). */
  seen: string;
}

/**
 * The reference prices (`eval/price/reference.json`), by wine id. One that does not say where and when it was
 * read, or names no wine of the test, stops the report: a price from nowhere judges nothing.
 */
export function readReference(json: unknown): Readonly<Record<string, Reference>> {
  if (typeof json !== "object" || json === null || Array.isArray(json))
    throw new Error("reference.json is not a list of prices by wine id.");
  for (const [id, value] of Object.entries(json)) {
    const r = value as Partial<Record<keyof Reference, unknown>> | null;
    if (
      !WINES.some((w) => w.id === id) ||
      !(typeof r?.eur === "number" && r.eur > 0) ||
      !(typeof r.page === "string" && r.page.startsWith("https://")) ||
      !(typeof r.seen === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.seen))
    )
      throw new Error(`reference.json: "${id}" needs a wine of the test, eur, page and seen.`);
  }
  return json as Record<string, Reference>;
}
