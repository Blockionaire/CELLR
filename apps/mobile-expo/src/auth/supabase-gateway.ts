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
 * supabase-js is used as a stateless caller here. It persists nothing (`persistSession: false`: its default store
 * on React Native would be AsyncStorage, which the contract forbids for tokens) and renews nothing on its own
 * (`autoRefreshToken: false`: the session manager is the one renewer). What it still holds in memory after a call
 * is dropped by `reset()`, which every wipe runs.
 */
export interface AuthGateway {
  /** Sends the e-mail code. Rejects with a SignInError. */
  sendCode(email: string): Promise<void>;
  /** Exchanges the code for a session. Rejects with a SignInError. */
  verifyCode(email: string, code: string): Promise<TokenSet>;
  /** Exchanges a refresh token for a new pair. Rejects with a RenewalError. */
  refresh(refreshToken: string): Promise<TokenSet>;
  /** Forgets the Auth client and whatever session it holds in memory. */
  reset(): void;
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
}): AuthGateway {
  let client: SupabaseClient | null = null;
  const auth = () => {
    client ??= createClient(options.supabaseUrl, options.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    return client.auth;
  };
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
    async sendCode(email) {
      const { error } = await settled(() =>
        auth().signInWithOtp({ email, options: { shouldCreateUser: true } }),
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

    reset() {
      client = null;
    },
  };
}
