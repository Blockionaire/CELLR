import {
  createClient,
  type AuthError,
  type Session,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { mapRenewalError, mapSignInError, SignInError, type AuthFailure } from "./auth-errors";
import { RenewalError, type TokenSet } from "./tokens";

/**
 * The ONLY file that talks to Supabase (enforced by eslint.config.js), and it talks to Supabase Auth only: the
 * e-mail code and the renewal, with the project URL and the publishable key, exactly the calls the web app's server
 * makes (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.1). No table, bucket or function is ever reached from the device:
 * data goes through /api/v1.
 *
 * supabase-js is used as a stateless caller here: EVERY CALL GETS A CLIENT OF ITS OWN, thrown away afterwards. A
 * client that lives on keeps state that breaks the contract's renewal rules (§3.4), whatever its options:
 *
 * - `verifyOtp` and `refreshSession` store the session they get, in memory even with `persistSession: false`.
 *   `refreshSession({ refresh_token })` first loads that stored session, and when it is within supabase-js's
 *   90-second margin of expiry (EXPIRY_MARGIN_MS) renews it by itself, then renews again with the token passed in.
 *   The session manager renews when fewer than 60 seconds are left, so that is nearly every renewal: one refresh
 *   token presented twice, and Auth ends the session.
 * - A refused renewal is cached per refresh token for a cooldown (`lastRefreshFailure`): the same call repeated
 *   within it gets the old answer without reaching Auth.
 *
 * A storage adapter that remembers nothing would cure the first but not the second, so a fresh client it is: it has
 * no stored session to renew, no failure to replay and no renewal in flight to join; single-flight is the session
 * manager's job (session.ts). `persistSession: false` keeps its store in memory (the default store on React Native
 * would be AsyncStorage, which the contract forbids for tokens) and `autoRefreshToken: false` starts no timer.
 * Covered with the real supabase-js against a fake Auth in supabase-gateway.renewal.test.ts.
 */
export interface AuthGateway {
  /** Sends the e-mail code, with the robot check's token if there is one. Rejects with a SignInError. */
  sendCode(email: string, captchaToken?: string): Promise<void>;
  /** Exchanges the code for a session. Rejects with a SignInError. */
  verifyCode(email: string, code: string): Promise<TokenSet>;
  /** Exchanges a refresh token for a new pair: exactly one call to Auth. Rejects with a RenewalError. */
  refresh(refreshToken: string): Promise<TokenSet>;
}

function toTokenSet(session: Session): TokenSet | null {
  const expiresAt = session.expires_at ?? Math.floor(Date.now() / 1000) + (session.expires_in ?? 0);
  if (!session.access_token || !session.refresh_token || !session.user?.id || !expiresAt)
    return null;
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt,
    userId: session.user.id,
  };
}

export function createSupabaseAuthGateway(options: {
  supabaseUrl: string;
  publishableKey: string;
  /** For tests only: the fetch supabase-js uses. */
  fetch?: typeof fetch;
}): AuthGateway {
  /** A new client for one call (see above): it starts with no session, no cached failure and nothing in flight. */
  const auth = (): SupabaseClient["auth"] =>
    createClient(options.supabaseUrl, options.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      ...(options.fetch ? { global: { fetch: options.fetch } } : {}),
    }).auth;
  /** A call that threw instead of answering: treated as "no answer". */
  const settled = async <T>(
    call: () => Promise<{ data: T; error: AuthError | null }>,
  ): Promise<{ data: T | null; error: AuthFailure | null }> => {
    try {
      return await call();
    } catch {
      return { data: null, error: { status: 0 } };
    }
  };

  return {
    async sendCode(email, captchaToken) {
      const { error } = await settled(() =>
        auth().signInWithOtp({
          email,
          options: { shouldCreateUser: true, ...(captchaToken ? { captchaToken } : {}) },
        }),
      );
      if (error) throw mapSignInError(error, "send");
    },

    async verifyCode(email, code) {
      const { data, error } = await settled(() =>
        auth().verifyOtp({ email, token: code, type: "email" }),
      );
      if (error) throw mapSignInError(error, "verify");
      const tokens = data?.session ? toTokenSet(data.session) : null;
      if (!tokens) throw new SignInError("OTP_INVALID");
      return tokens;
    },

    async refresh(refreshToken) {
      const { data, error } = await settled(() =>
        auth().refreshSession({ refresh_token: refreshToken }),
      );
      if (error) throw mapRenewalError(error);
      const tokens = data?.session ? toTokenSet(data.session) : null;
      // An answer without a usable session is not a refusal: keep what we have and try again later.
      if (!tokens) throw new RenewalError("unavailable");
      return tokens;
    },
  };
}
