/**
 * WHEN THE APP MAY ASK FOR A RATING in the App Store: the rules, apart from the phone (prompt.ts does the asking).
 *
 * It is Apple's own prompt and nothing else. The app never asks first whether someone is happy, never looks at a rating
 * they gave a wine, sends nobody anywhere else, and offers nothing in return: everyone who comes here is asked alike.
 * Apple decides whether the prompt shows at all: at most three times in 365 days, and never to someone who switched it off.
 */

/**
 * Off until CELLR is in the App Store. While it is off, nothing is asked, counted or kept. Switching it on is a change
 * here, in a release: the days below are counted from then on, also for someone who has had the app for long.
 */
export const REVIEW_PROMPT_ON: boolean = false;

const DAY = 24 * 60 * 60 * 1000;
/** Not in the first days: this long after the first good moment, which is never before the first use. */
export const FIRST_DAYS = 14;
/** Good moments before each ask, also before a second one. */
export const GOOD_MOMENTS = 3;
/** Between two asks. Apple itself would allow three a year. */
export const GAP_DAYS = 180;
/** After something went wrong: not that day, whatever goes well next. */
export const QUIET_DAYS = 1;

/**
 * What the phone keeps of it: three moments (ms) and a count, nothing of whom or of which bottle. All but `asked` is what
 * the person signed in did, and goes with them (`afterWipe`).
 */
export interface ReviewLog {
  /** The first good moment. */
  since: number | null;
  /** Good moments since the last ask. */
  good: number;
  asked: number | null;
  /** When something last went wrong. */
  trouble: number | null;
}

export const EMPTY_LOG: ReviewLog = { since: null, good: 0, asked: null, trouble: null };

/** A moment that lies ahead (the clock was put back) becomes now: every wait then starts again. */
const notAhead = (at: number | null, now: number) => (at === null ? null : Math.min(at, now));
const settled = (log: ReviewLog, now: number): ReviewLog => ({
  since: notAhead(log.since, now),
  good: log.good,
  asked: notAhead(log.asked, now),
  trouble: notAhead(log.trouble, now),
});

/** Something went well: a bottle was opened, and stayed so. */
export function afterGood(log: ReviewLog, now: number): ReviewLog {
  const then = settled(log, now);
  return { ...then, since: then.since ?? now, good: then.good + 1 };
}

/** Something went wrong: a screen crashed, or a change did not get through. */
export const afterTrouble = (log: ReviewLog, now: number): ReviewLog => ({
  ...settled(log, now),
  trouble: now,
});

/** It was asked: the count starts again. */
export const afterAsk = (log: ReviewLog, now: number): ReviewLog => ({
  ...settled(log, now),
  asked: now,
  good: 0,
});

/**
 * Whoever was signed in has gone (signed out, deleted the account, another person): what they did goes too, so that the next
 * person begins at nothing. Only when it was last asked stays, because Apple counts its prompts for the phone and not for
 * a person. Null when there is nothing to keep.
 */
export const afterWipe = (log: ReviewLog): ReviewLog | null =>
  log.asked === null ? null : { ...EMPTY_LOG, asked: log.asked };

/** Whether to ask now. A clock that was put back never leads to asking sooner. */
export function mayAsk(log: ReviewLog, now: number): boolean {
  const past = (at: number, days: number) => now - at >= days * DAY;
  if (log.since === null || !past(log.since, FIRST_DAYS)) return false;
  if (log.good < GOOD_MOMENTS) return false;
  if (log.asked !== null && !past(log.asked, GAP_DAYS)) return false;
  return log.trouble === null || past(log.trouble, QUIET_DAYS);
}

/** The log as text, and back. Text that is not one counts as nothing kept: the waiting starts again. */
export const writeLog = (log: ReviewLog): string => JSON.stringify(log);

export function readLog(text: string | null): ReviewLog {
  if (text === null) return EMPTY_LOG;
  try {
    const { since, good, asked, trouble } = JSON.parse(text) as Record<string, unknown>;
    const moment = (v: unknown): v is number | null =>
      v === null || (typeof v === "number" && Number.isFinite(v));
    if (!moment(since) || !moment(asked) || !moment(trouble)) return EMPTY_LOG;
    if (typeof good !== "number" || !Number.isInteger(good) || good < 0) return EMPTY_LOG;
    return { since, good, asked, trouble };
  } catch {
    return EMPTY_LOG;
  }
}
