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
  /**
   * Sends a 6-digit code to an existing account's email, to confirm it is them before a PIN is set or changed. With a
   * client that holds no cookies: the browser's session and its sign-in state are not touched, and no account is made.
   */
  sendStepUpCode(email: string): Promise<void>;
  /**
   * Checks such a code with Supabase Auth. Auth answers a right code with a new session; that session is ended at once
   * and its tokens never leave the server. Returns whose code it was.
   */
  confirmStepUpCode(email: string, code: string): Promise<{ userId: string }>;
  /** Ends the cookie session of this browser (local scope). */
  signOut(): Promise<void>;
  /**
   * Ends the session a native client's access token belongs to (local scope), so its refresh token stops working.
   * The token must already be verified (`verifiedBearer`). Resolves only when Auth ended the session or says it no
   * longer exists. The access token itself stays verifiable until it expires; see docs/mobile/NATIVE-AUTH-CONTRACT.md.
   */
  revokeSession(accessToken: string): Promise<void>;
}
