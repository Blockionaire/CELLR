import type { RateLimitInfo } from "@cellr/domain";

/** The limits a person meets while scanning, each with its own word; any other limit is "requests". */
const NAMED = ["scans", "uploads", "insights"] as const;
type Named = (typeof NAMED)[number] | "other";
const isNamed = (name: string): name is (typeof NAMED)[number] =>
  (NAMED as readonly string[]).includes(name);

type LimitKey = "errors.limit.until" | "errors.limit.later" | `errors.limit.what.${Named}`;
type Words = (key: LimitKey, values?: Record<string, string | number>) => string;

/** The local time of day (hours and minutes) at which a wait ends. */
export function resumeClock(at: number, locale: string): string {
  return new Date(at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

/**
 * What to say when a per-person limit refused something: which limit, how much it allows, and when the person can
 * go on, in their own words. Says "within the hour" when the server could not tell the time.
 */
export function limitMessage(
  limit: RateLimitInfo,
  t: Words,
  locale: string,
  now: number = Date.now(),
): string {
  const what = t(`errors.limit.what.${isNamed(limit.name) ? limit.name : "other"}`);
  if (limit.retryAfterSeconds === null) return t("errors.limit.later", { max: limit.max, what });
  return t("errors.limit.until", {
    max: limit.max,
    what,
    time: resumeClock(now + limit.retryAfterSeconds * 1000, locale),
  });
}
