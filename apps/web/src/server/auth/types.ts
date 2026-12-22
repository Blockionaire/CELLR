import "server-only";
import type { NativePinSession } from "@cellr/domain";

/** What the auth service needs from Supabase Auth. Implemented by gateway.ts; faked in tests. */
export interface AuthGateway {
  sendEmailOtp(email: string): Promise<void>;
  /** Verifies the code and establishes the session (cookies) on success. Returns who signed in. */
  verifyEmailOtp(email: string, code: string): Promise<{ userId: string }>;
  /** Exchanges a one-time sign-in token (made by the server after a right PIN) for a session (cookies). */
  verifyTokenHash(tokenHash: string): Promise<void>;
  /**
   * The same exchange for a native client, with a client that holds no cookies: the session is returned, to go into
   * the response body, and nothing is written to the response's cookies.
   */
  exchangeTokenHash(tokenHash: string): Promise<NativePinSession>;
  /** Ends the cookie session of this browser (local scope). */
  signOut(): Promise<void>;
  /**
   * Ends the session a native client's access token belongs to (local scope), so its refresh token stops working.
   * The token must already be verified (`verifiedBearer`). Resolves only when Auth ended the session or says it no
   * longer exists. The access token itself stays verifiable until it expires; see docs/mobile/NATIVE-AUTH-CONTRACT.md.
   */
  revokeSession(accessToken: string): Promise<void>;
}
