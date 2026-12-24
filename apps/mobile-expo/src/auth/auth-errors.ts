import { RenewalError } from "./tokens";

/**
 * What a failure from Supabase Auth means to the person, with the same outcomes as the web app's server
 * (`mapAuthError` in apps/web/src/server/auth/gateway.ts; contract §3.1): a rate limit is "try again later", a 4xx
 * on verify is a wrong or expired code, and no answer at all is OUR problem and never "wrong code".
 */
export type SignInFailure =
  /** Too many tries: wait and try again. */
  | "RATE_LIMITED"
  /** The code was wrong or has expired. */
  | "OTP_INVALID"
  /**
   * The PIN did not work: wrong, none set for that address, an unknown address, or switched off after five wrong
   * tries. The server answers all of these alike (contract §3.1.1), so the client cannot and does not tell them apart.
   */
  | "PIN_INVALID"
  /** Auth was not reached. Retryable. */
  | "NETWORK"
  /**
   * The sign-up allow-list refused this address (contract §3.1 step 3, S5): recognised from the one answer Supabase
   * Auth gives for it, and for no other.
   */
  | "SIGNUP_CLOSED"
  /** Auth wanted a robot check that was missing or did not hold (auth/robot-check.ts): no code was sent. Retryable. */
  | "CHECK_FAILED"
  /** There is a robot check that this version of the app does not know: only a newer app can ask for a code. */
  | "UPDATE_REQUIRED"
  /** Anything else on our side. Retryable. */
  | "INTERNAL";

export class SignInError extends Error {
  readonly failure: SignInFailure;
  constructor(failure: SignInFailure) {
    super(failure);
    this.name = "SignInError";
    this.failure = failure;
  }
}

/** The parts of a supabase-js AuthError this client reads. */
export interface AuthFailure {
  status?: number | undefined;
  code?: string | undefined;
  name?: string | undefined;
  message?: string | undefined;
}

const isRateLimit = (error: AuthFailure) =>
  error.status === 429 ||
  error.code === "over_email_send_rate_limit" ||
  error.code === "over_request_rate_limit";

/** No HTTP answer: supabase-js reports a failed fetch as a retryable error with status 0. */
const noAnswer = (error: AuthFailure) => !error.status || error.status <= 0;

/**
 * How Supabase Auth reports the row the sign-up allow-list's trigger refused: as any failed insert into
 * `auth.users`. All three parts must match, so that no other server error is taken for "not on the list". It cannot
 * tell the list apart from another database failure while a user is created; that is rare, and the sentence is soft
 * enough for it (contract §3.1 step 3).
 */
const isAllowListRefusal = (error: AuthFailure) =>
  error.status === 500 &&
  error.code === "unexpected_failure" &&
  error.message === "Database error saving new user";

export function mapSignInError(error: AuthFailure, step: "send" | "verify"): SignInError {
  if (isRateLimit(error)) return new SignInError("RATE_LIMITED");
  if (noAnswer(error)) return new SignInError("NETWORK");
  const status = error.status ?? 0;
  if (step === "verify") {
    if (
      error.code === "otp_expired" ||
      error.code === "invalid_credentials" ||
      (status >= 400 && status < 500)
    )
      return new SignInError("OTP_INVALID");
    return new SignInError("INTERNAL");
  }
  if (error.code === "captcha_failed") return new SignInError("CHECK_FAILED");
  return new SignInError(isAllowListRefusal(error) ? "SIGNUP_CLOSED" : "INTERNAL");
}

/**
 * A failed renewal (contract §3.4). Only a real 4xx ANSWER from Supabase Auth ends the session. supabase-js reports
 * such an answer as an `AuthApiError`; the errors it makes up itself also carry 4xx statuses (a refresh it discarded
 * is a 409, a missing session a 400) and say nothing about what the server thinks. Those, a rate limit, a 5xx and no
 * answer at all keep the tokens, and so does an error this client does not recognise: signing someone out is never
 * the guess.
 */
export function mapRenewalError(error: AuthFailure): RenewalError {
  if (isRateLimit(error) || noAnswer(error) || error.name !== "AuthApiError")
    return new RenewalError("unavailable");
  const status = error.status ?? 0;
  return new RenewalError(status >= 400 && status < 500 ? "refused" : "unavailable");
}
