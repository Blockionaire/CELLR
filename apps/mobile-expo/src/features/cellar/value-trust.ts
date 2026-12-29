import {
  formatOwnDay,
  samePageKey,
  valueBasisOf,
  valueSizeUnsure,
  type ValueBasis,
  type VintageInsightView,
} from "@cellr/domain";
import type { Translate } from "../places/copy";

/**
 * HOW SURE A VALUE IS, worked out from what is stored with it: from how many separate sites its prices come, how far
 * they lie apart, and what kind of prices they are. Nothing is asked for it, and no percentage is made up: each reason
 * is a sentence that says what the value rests on. One's own value has none: it is what the household says it is.
 */
export type Trust =
  /** Three sites or more, close together. */
  | "fair"
  /** Two sites, close together. */
  | "few"
  /** Several sites, far apart. */
  | "wide"
  /** One website. */
  | "one"
  /** Auctions only. */
  | "auction"
  /** No page behind it: the AI's own idea, or a value from before pages were kept. */
  | "guess"
  /** No page says which bottle size it is for. */
  | "size";

const SITES_FOR_FAIR = 3;
/** The highest price is at most this many times the lowest. */
const CLOSE = 1.5;
/** A look-up older than this is said to be old. */
const OLD_DAYS = 365;

/** From how many separate sites the prices come; a saved copy keeps their number too (offline/copy-format.ts). */
const sitesOf = (view: VintageInsightView): number =>
  new Set((view.valuation?.sources ?? []).flatMap((s) => samePageKey(s.url)?.split("/")[0] ?? []))
    .size;

export function valueTrust(view: VintageInsightView): Trust | null {
  const basis = valueBasisOf(view);
  if (basis === null || basis === "own") return null;
  const looked = view.valuation;
  if (!looked || looked.sources.length === 0) return "guess";
  if (valueSizeUnsure(view)) return "size";
  if (basis === "auction") return "auction";
  if (basis === "offer") return "one";
  if (looked.highCents > looked.lowCents * CLOSE) return "wide";
  return sitesOf(view) >= SITES_FOR_FAIR ? "fair" : "few";
}

/** The day the value shown was looked up; null for one's own (no day is kept) and for the AI's own idea. */
export const lookedUpOn = (view: VintageInsightView): string | null =>
  view.myValueCents === null ? (view.valuation?.valuedAt ?? null) : null;

const key = (name: string) => `mobile.cellar.trust.${name}`;

/** Under the value: how sure it is, its day when the page does not say one already, and that it is old. */
export function trustWords(
  t: Translate,
  view: VintageInsightView,
  { locale, now }: { locale: string; now: number },
): string[] {
  const trust = valueTrust(view);
  if (trust === null) return [];
  const looked = lookedUpOn(view);
  const written = looked === null ? view.insight?.generatedAt : undefined;
  // an estimate is as old as the profile it was written in, a found price as its look-up
  const since = looked ?? written;
  const old = since !== undefined && now - Date.parse(since) > OLD_DAYS * 86_400_000;
  return [
    // no known size is said at the amount itself, with what it means for the totals: not a second time
    ...(trust === "size" ? [] : [t(key(trust))]),
    // a profile can be filled in later without its value changing: the day is the profile's, and is called that
    ...(written ? [t(key("profileOf"), { day: formatOwnDay(written, locale) })] : []),
    ...(old ? [t(key(looked === null ? "oldProfile" : "old"))] : []),
  ];
}

/** Under the worth in the tiles at the top of a wine's page: "Estimate from prices found, 3 Dec 2026". */
export function worthSource(
  t: Translate,
  { basis, on }: { basis: ValueBasis | null; on: string | null },
  locale: string,
): string | null {
  if (basis === null) return null;
  const kind = t(`valueDetail.kind.${basis}`);
  return on === null ? kind : `${kind}, ${formatOwnDay(on, locale)}`;
}
