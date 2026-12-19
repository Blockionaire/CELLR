import { describe, expect, it } from "vitest";
import { mapRenewalError, mapSignInError } from "./auth-errors";

describe("a failed sign-in step, as the person hears it (contract §3.1)", () => {
  it.each([
    [{ status: 429 }, "send"],
    [{ status: 429 }, "verify"],
    [{ status: 400, code: "over_email_send_rate_limit" }, "send"],
    [{ status: 400, code: "over_request_rate_limit" }, "verify"],
  ] as const)("a rate limit is 'try again later' (%j at %s)", (error, step) => {
    expect(mapSignInError(error, step).failure).toBe("RATE_LIMITED");
  });

  it.each([
    [{ status: 403, code: "otp_expired" }],
    [{ status: 400, code: "invalid_credentials" }],
    [{ status: 422 }],
  ])("a 4xx on verify is a wrong or expired code (%j)", (error) => {
    expect(mapSignInError(error, "verify").failure).toBe("OTP_INVALID");
  });

  it.each([[{ status: 0 }], [{}], [{ status: undefined, name: "AuthRetryableFetchError" }]])(
    "no answer is a network failure, never 'wrong code' (%j)",
    (error) => {
      expect(mapSignInError(error, "verify").failure).toBe("NETWORK");
      expect(mapSignInError(error, "send").failure).toBe("NETWORK");
    },
  );

  it("a server error while verifying is ours, not a wrong code", () => {
    expect(mapSignInError({ status: 500 }, "verify").failure).toBe("INTERNAL");
  });

  /** What Supabase Auth answers when the sign-up allow-list's trigger refuses the new user (contract §3.1 step 3). */
  const notOnTheList = {
    name: "AuthApiError",
    status: 500,
    code: "unexpected_failure",
    message: "Database error saving new user",
  };

  it("an address the allow-list refuses is 'not on the list yet'", () => {
    expect(mapSignInError(notOnTheList, "send").failure).toBe("SIGNUP_CLOSED");
  });

  it.each([
    [{ ...notOnTheList, status: 503 }],
    [{ ...notOnTheList, code: "conflict" }],
    [{ ...notOnTheList, code: undefined }],
    [{ ...notOnTheList, message: "Database error finding user" }],
    [{ ...notOnTheList, message: undefined }],
    [{ status: 500 }],
    [{ status: 422, code: "otp_disabled" }],
    [{ status: 400, code: "validation_failed" }],
  ])(
    "any other refusal to send a code is the general error, never 'not on the list' (%j)",
    (error) => {
      expect(mapSignInError(error, "send").failure).toBe("INTERNAL");
    },
  );

  it("the allow-list's answer means nothing while verifying a code", () => {
    expect(mapSignInError(notOnTheList, "verify").failure).toBe("INTERNAL");
  });
});

describe("a failed renewal (contract §3.4)", () => {
  /** A real HTTP answer from Supabase Auth, as supabase-js reports it. */
  const answer = (status: number, code?: string) => ({ name: "AuthApiError", status, code });

  it.each([
    [answer(400, "refresh_token_not_found")],
    [answer(400, "refresh_token_already_used")],
    [answer(401)],
    [answer(403, "session_not_found")],
  ])("a 4xx answer from Auth ends the session (%j)", (error) => {
    expect(mapRenewalError(error).kind).toBe("refused");
  });

  it.each([
    [{ name: "AuthRetryableFetchError", status: 0 }],
    [{}],
    [answer(500)],
    [{ name: "AuthRetryableFetchError", status: 502 }],
    [answer(429)],
    [answer(400, "over_request_rate_limit")],
  ])("no answer, a 5xx or a rate limit keeps the tokens (%j)", (error) => {
    expect(mapRenewalError(error).kind).toBe("unavailable");
  });

  it.each([
    // the client library's own errors, with the statuses it gives them (auth-js lib/errors)
    [{ name: "AuthRefreshDiscardedError", status: 409 }],
    [{ name: "AuthSessionMissingError", status: 400 }],
    [{ name: "AuthInvalidTokenResponseError", status: 500 }],
    [{ name: "AuthUnknownError" }],
    [{ status: 400 }],
  ])("an error the client library made up itself never ends the session (%j)", (error) => {
    expect(mapRenewalError(error).kind).toBe("unavailable");
  });
});
