/**
 * Typed, human-facing errors. Services throw DomainError; the API layer maps `code` to an HTTP
 * status and the UI maps `code` to copy. Nothing above the service layer sees a raw database error.
 */
export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION",
  "CONFLICT",
  "RATE_LIMITED",
  "AI_UNAVAILABLE",
  "UPLOAD_REJECTED",
  "INVITE_INVALID",
  "OTP_INVALID",
  "PIN_INVALID",
  "REAUTH_REQUIRED",
  "SIGNUP_CLOSED",
  /** The person has not (or no longer) agreed to send this to the AI provider (./ai-consent). Not retryable. */
  "CONSENT_REQUIRED",
  /**
   * The request was put together for someone else than the person signed in now (another account signed in on the
   * same browser or device since): refused before anything was done (./client-person). Not retryable: the client
   * starts over for whoever is signed in.
   */
  "PERSON_CHANGED",
  /**
   * Deleting an account: Supabase Auth refused to delete the sign-in, so it certainly still exists
   * (server/account/service.ts). Only for a refusal that is certain; when the sign-in may have been deleted (no
   * answer, a server error) the answer is INTERNAL, which promises nothing. Retryable.
   */
  "ACCOUNT_NOT_DELETED",
  /**
   * A write into the household was meant for another household than the active one (switched on the web or another
   * device since the client last read GET /me): refused before anything was done (./client-household). Not
   * retryable as it is: the client reads GET /me again first.
   */
  "HOUSEHOLD_CHANGED",
  "INTERNAL",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** HTTP status for each code (used by /api/v1; native clients get the same contract). */
export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 422,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  AI_UNAVAILABLE: 503,
  UPLOAD_REJECTED: 422,
  INVITE_INVALID: 422,
  OTP_INVALID: 422,
  PIN_INVALID: 422,
  REAUTH_REQUIRED: 403,
  SIGNUP_CLOSED: 403,
  CONSENT_REQUIRED: 403,
  PERSON_CHANGED: 409,
  ACCOUNT_NOT_DELETED: 409,
  HOUSEHOLD_CHANGED: 409,
  INTERNAL: 500,
};

/**
 * Default copy for every code — human, calm, always pointing at a next step. Never HTTP jargon.
 * (The UI will key translations off `code`; these are the English source strings.)
 */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHENTICATED: "Please sign in to continue.",
  FORBIDDEN: "You don't have access to that.",
  NOT_FOUND: "We couldn't find that.",
  VALIDATION: "Something in that doesn't look right. Please check it and try again.",
  CONFLICT: "That can't be done right now.",
  RATE_LIMITED: "That's a lot of tries in a short time. Give it a minute and try again.",
  AI_UNAVAILABLE:
    "Our sommelier is taking a break. Please try again in a moment. If you've used the AI a lot today, it's back tomorrow.",
  UPLOAD_REJECTED: "We couldn't use that photo. Try another one.",
  INVITE_INVALID: "That invite code didn't work. Check it, or ask for a new one.",
  OTP_INVALID: "That code didn't work. Check it, or ask for a new one.",
  PIN_INVALID:
    "That PIN didn't work. After five wrong tries the PIN switches off and you sign in with an email code.",
  REAUTH_REQUIRED: "First confirm it's you with a code we email you.",
  SIGNUP_CLOSED: "CELLR is invite-only for now, and this email isn't on the list yet.",
  CONSENT_REQUIRED:
    "This uses the AI, which needs your permission first. You can allow it, or carry on without it.",
  PERSON_CHANGED: "You are signed in as someone else now. Look at your choice about the AI again.",
  ACCOUNT_NOT_DELETED: "Your account is still there: deleting it didn't work this time. Try again.",
  HOUSEHOLD_CHANGED:
    "Your active household changed, so this was not saved in it: check that you are in the right one.",
  INTERNAL: "Something went wrong on our side. Please try again.",
};

/**
 * Which per-person limit refused a request (RATE_LIMITED only), so the app can say what was reached and when the
 * person can go on. `retryAfterSeconds` is null when the server could not tell (the window is never longer than
 * `windowSeconds`).
 */
export interface RateLimitInfo {
  /** The limit's name, e.g. "scans" or "uploads". */
  name: string;
  /** How many are allowed per window. */
  max: number;
  windowSeconds: number;
  retryAfterSeconds: number | null;
}

export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;
  readonly limit: RateLimitInfo | null;

  constructor(
    code: ErrorCode,
    message?: string,
    options?: { retryable?: boolean; cause?: unknown; limit?: RateLimitInfo },
  ) {
    super(
      message ?? ERROR_MESSAGES[code],
      options?.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "DomainError";
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.limit = options?.limit ?? null;
  }
}

export const isDomainError = (e: unknown): e is DomainError => e instanceof DomainError;

/** Wire format of every failed /api/v1 response. */
export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; retryable: boolean; limit?: RateLimitInfo };
}

/** Reads a `limit` from an error body; anything not shaped like one is null. */
export function parseRateLimitInfo(value: unknown): RateLimitInfo | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const whole = (n: unknown, min: number) =>
    typeof n === "number" && Number.isInteger(n) && n >= min;
  if (typeof v.name !== "string" || !/^[a-z0-9_]{1,40}$/.test(v.name)) return null;
  if (!whole(v.max, 1) || !whole(v.windowSeconds, 1)) return null;
  const retry = v.retryAfterSeconds;
  if (retry !== null && !whole(retry, 0)) return null;
  return {
    name: v.name,
    max: v.max as number,
    windowSeconds: v.windowSeconds as number,
    retryAfterSeconds: retry as number | null,
  };
}
