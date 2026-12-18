import "server-only";
import { AuthError } from "@supabase/supabase-js";
import { DomainError } from "@cellr/domain";
import { createBearerClient, createCookieClient } from "@/server/db/clients";
import type { AuthGateway } from "./types";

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
  // A real 4xx answer from Auth means the code was wrong/expired. Status 0 / missing means we never
  // got an answer (network down) — that is OUR problem, retryable, and must not be blamed on the user.
  const status = error.status ?? 0;
  if (
    step === "verify" &&
    (code === "otp_expired" || code === "invalid_credentials" || (status >= 400 && status < 500))
  ) {
    return new DomainError("OTP_INVALID");
  }
  return new DomainError("INTERNAL", undefined, { cause: error, retryable: true });
}

/**
 * What a failed revocation of a native session comes to. A 4xx means the token's session is already gone (expired,
 * revoked, the account deleted) or the token was never good: nothing is left to end, so signing out succeeded, as
 * supabase-js treats its own sign-out. A rate limit, or an auth server that did not answer, is ours and retryable.
 */
export function mapRevokeError(error: AuthError): DomainError | null {
  const status = error.status ?? 0;
  if (error.code === "over_request_rate_limit" || status === 429) {
    return new DomainError("RATE_LIMITED", undefined, { retryable: true });
  }
  if (status >= 400 && status < 500) return null;
  return new DomainError("INTERNAL", undefined, { cause: error, retryable: true });
}

export async function createAuthGateway(): Promise<AuthGateway> {
  const db = await createCookieClient();
  return {
    async sendEmailOtp(email) {
      const { error } = await db.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      if (error) throw mapAuthError(error, "send");
    },
    async verifyEmailOtp(email, code) {
      const { data, error } = await db.auth.verifyOtp({ email, token: code, type: "email" });
      if (error) throw mapAuthError(error, "verify");
      if (!data.user) throw new DomainError("OTP_INVALID");
      return { userId: data.user.id };
    },
    async verifyTokenHash(tokenHash) {
      const { error } = await db.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
      if (error) throw mapAuthError(error, "send"); // a token we just made should work: if not, it is ours
    },
    async signOut() {
      // Local scope: ends this device's session only.
      const { error } = await db.auth.signOut({ scope: "local" });
      if (error) throw new DomainError("INTERNAL", undefined, { cause: error, retryable: true });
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
