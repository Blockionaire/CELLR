import "server-only";
import { AuthError, createClient } from "@supabase/supabase-js";
import { DomainError } from "@cellr/domain";
import { createBearerClient, createCookieClient } from "@/server/db/clients";
import { signInFactsFromClaims } from "@/server/db/session";
import { getServerEnv } from "@/server/env";
import { logWarn } from "@/server/log";
import type { AuthGateway } from "./types";

/** Keep upstream text and nested causes out of the API error path. */
function authFailure(error: AuthError, retryable: boolean): DomainError {
  const cause = { name: "AuthError", code: error.code, status: error.status };
  return new DomainError("INTERNAL", undefined, { cause, retryable });
}

/** Maps Supabase Auth failures to domain errors (and therefore human copy). */
export function mapAuthError(error: AuthError, step: "send" | "verify"): DomainError {
  const code = error.code ?? "";
  if (
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    error.status === 429
  ) {
    return new DomainError("RATE_LIMITED", undefined, { retryable: true });
  }
  // The robot check is on in Supabase, and the token was missing, already used, too old or not Cloudflare's.
  if (step === "send" && code === "captcha_failed") return new DomainError("CHECK_FAILED");
  // A real 4xx answer from Auth means the code was wrong/expired. Status 0 / missing means we never
  // got an answer (network down) — that is OUR problem, retryable, and must not be blamed on the user.
  const status = error.status ?? 0;
  if (
    step === "verify" &&
    (code === "otp_expired" || code === "invalid_credentials" || (status >= 400 && status < 500))
  ) {
    return new DomainError("OTP_INVALID");
  }
  return authFailure(error, true);
}

/** The options of a request for a code: the robot check's token only when there is one. */
const withToken = (captchaToken: string | undefined) => (captchaToken ? { captchaToken } : {});

/**
 * A request for a code that Auth refused. A refused robot check is logged, without the address: many of them, with a
 * token, mean that the two Turnstile keys do not belong together (docs/OPEN-SIGNUP.md).
 */
function notSent(error: AuthError, captchaToken: string | undefined): DomainError {
  const mapped = mapAuthError(error, "send");
  if (mapped.code === "CHECK_FAILED")
    logWarn("robot_check_refused", { token: captchaToken ? "sent" : "missing" });
  return mapped;
}

/**
 * What a failed revocation of a native session comes to. The token was verified just before (the route is `authed`),
 * so only Auth saying that the token's session, or its user, no longer exists means there is nothing left to end:
 * signed out. Anything else is not:
 *  - a token Auth itself will not take (`bad_jwt`: it expired in between, or its signing key changed) is a 401, so the
 *    client renews and retries (contract §3.4);
 *  - a rate limit, or an auth server that did not answer, is retryable;
 *  - any other refusal (a wrong key on our side, a request Auth calls invalid) is our error, never "signed out".
 */
export function mapRevokeError(error: AuthError): DomainError | null {
  const status = error.status ?? 0;
  const code = error.code ?? "";
  if (code === "session_not_found" || code === "user_not_found") return null;
  if (code === "over_request_rate_limit" || status === 429) {
    return new DomainError("RATE_LIMITED", undefined, { retryable: true });
  }
  if (code === "bad_jwt") return new DomainError("UNAUTHENTICATED");
  return authFailure(error, status < 400 || status >= 500);
}

/**
 * A client with no cookie store, no storage and no refresh timer: a session it gets lives in its memory only, for as
 * long as the request needs it.
 */
function statelessClient() {
  const { supabaseUrl, supabasePublishableKey } = getServerEnv();
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/**
 * The session id in an access token Auth has just issued to this server (not one a caller sent, which is verified in
 * `resolveSession`): read, not verified. Null when it does not say.
 */
export function sessionIdOf(accessToken: string | undefined): string | null {
  try {
    const payload = accessToken?.split(".")[1];
    if (!payload) return null;
    return signInFactsFromClaims(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")))
      .sessionId;
  } catch {
    return null;
  }
}

/**
 * Exchanges a one-time sign-in token on a client without cookies, and keeps the session only when it is `userId`'s:
 * the PIN was checked for that person, and the token goes by e-mail address. Anyone else's session is ended at once
 * (best effort: its tokens never left this function) and the answer is PIN_INVALID, like a wrong PIN.
 */
async function exchangeFor(tokenHash: string, userId: string) {
  const db = statelessClient();
  const { data, error } = await db.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (error) throw mapAuthError(error, "send"); // a token we just made should work: if not, it is ours
  const session = data.session;
  if (session && (data.user?.id !== userId || session.user?.id !== userId)) {
    await db.auth.admin.signOut(session.access_token, "local").catch(() => undefined);
    throw new DomainError("PIN_INVALID");
  }
  if (!session?.access_token || !session.refresh_token || !session.expires_at) {
    throw new DomainError("INTERNAL", undefined, { retryable: true });
  }
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
  };
}

export async function createAuthGateway(): Promise<AuthGateway> {
  return {
    async sendEmailOtp(email, captchaToken) {
      const db = await createCookieClient();
      const { error } = await db.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: true, ...withToken(captchaToken) },
      });
      if (error) throw notSent(error, captchaToken);
    },
    async verifyEmailOtp(email, code) {
      const db = await createCookieClient();
      const { data, error } = await db.auth.verifyOtp({ email, token: code, type: "email" });
      if (error) throw mapAuthError(error, "verify");
      if (!data.user) throw new DomainError("OTP_INVALID");
      return { userId: data.user.id, sessionId: sessionIdOf(data.session?.access_token) };
    },
    async verifyTokenHash(tokenHash, userId) {
      // Exchanged first where no cookie can be written, checked, and only then handed to the cookie client.
      const tokens = await exchangeFor(tokenHash, userId);
      const db = await createCookieClient();
      const { error } = await db.auth.setSession(tokens);
      if (error) throw authFailure(error, true);
    },
    async exchangeTokenHash(tokenHash, userId) {
      // The session lives in this client's memory only, for as long as it takes to hand it to the native caller,
      // which renews it with Supabase Auth itself.
      return exchangeFor(tokenHash, userId);
    },
    async sendStepUpCode(email, captchaToken) {
      const { error } = await statelessClient().auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, ...withToken(captchaToken) },
      });
      if (error) throw notSent(error, captchaToken);
    },
    async confirmStepUpCode(email, code) {
      const db = statelessClient();
      const { data, error } = await db.auth.verifyOtp({ email, token: code, type: "email" });
      if (error) throw mapAuthError(error, "verify");
      if (!data.user) throw new DomainError("OTP_INVALID");
      // Only the confirmation is wanted, not the session Auth made with it: ended at once (best effort: its tokens
      // were never stored or sent anywhere, so a failed logout leaves a session nobody holds).
      const token = data.session?.access_token;
      if (token) await db.auth.admin.signOut(token, "local").catch(() => undefined);
      return { userId: data.user.id };
    },
    async signOut() {
      const db = await createCookieClient();
      // Local scope: ends this device's session only.
      const { error } = await db.auth.signOut({ scope: "local" });
      if (error) throw authFailure(error, true);
    },
    async revokeSession(accessToken) {
      // Supabase Auth's own logout, authorised by the caller's access token alone (no service role): it ends that
      // token's session, so its refresh token can no longer renew it. Local scope: this device only.
      const { error } = await createBearerClient(accessToken).auth.admin.signOut(
        accessToken,
        "local",
      );
      const mapped = error ? mapRevokeError(error) : null;
      if (mapped) throw mapped;
    },
  };
}
