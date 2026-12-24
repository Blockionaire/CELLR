import "server-only";
import {
  DomainError,
  type NativePinSession,
  type OtpRequest,
  type OtpVerify,
  type PinSignIn,
  type PinStatus,
} from "@cellr/domain";
import { checkPin, pinStatus, recordPinProof, spendPinStepUp } from "@/server/privileged/pin";
import { spendSignInBudget } from "@/server/privileged/sign-in-budget";
import { isSignupAllowed } from "@/server/privileged/signup";
import type { AuthGateway } from "./types";

export interface AuthServiceDeps {
  /**
   * Counts a request for a code, or a try of one, for this visitor and this address, before either is looked at;
   * RATE_LIMITED when a budget is used up.
   */
  spendSignIn: (step: "code" | "check", email: string, source: string | null) => Promise<void>;
  /** Friendly beta pre-check. The database trigger is the real gate. */
  isSignupAllowed: (email: string) => Promise<boolean>;
  /**
   * A right PIN gives a one-time sign-in token; a wrong one (or none) gives null and is counted. `source` is the
   * caller's address as the platform saw it (`clientSource`), for the per-source budget.
   */
  checkPin: (
    email: string,
    pin: string,
    source: string | null,
  ) => Promise<{ tokenHash: string; userId: string } | null>;
  pinStatus: (userId: string) => Promise<PinStatus>;
  /** Spends one of this person's step-up codes or confirmations; RATE_LIMITED when none is left. */
  spendPinStepUp: (userId: string, step: "code" | "confirm") => Promise<void>;
  /** This session may set a PIN for the next 10 minutes. */
  recordPinProof: (userId: string, sessionId: string) => Promise<void>;
}

/** The signed-in caller of a step-up: from the verified session (`RequestContext`), never from the request body. */
export interface StepUpCaller {
  userId: string;
  email: string | null;
  sessionId: string | null;
}

export function createAuthService(
  gateway: AuthGateway,
  deps: AuthServiceDeps = {
    spendSignIn: spendSignInBudget,
    isSignupAllowed,
    checkPin,
    pinStatus,
    spendPinStepUp,
    recordPinProof,
  },
) {
  return {
    /** `source`: the caller's address as the platform saw it (`clientSource`), for the budget per visitor. */
    async requestCode({ email, captchaToken }: OtpRequest, source: string | null): Promise<void> {
      await deps.spendSignIn("code", email, source);
      if (!(await deps.isSignupAllowed(email))) throw new DomainError("SIGNUP_CLOSED");
      await gateway.sendEmailOtp(email, captchaToken);
    },
    /**
     * Signs in with the emailed code; says whether this person has a PIN (so the app can offer one). The server
     * verified this code itself, so the session it started may set a PIN for 10 minutes without another code: that
     * proof is recorded for its session id. Best effort: without it the person is asked for a code once more.
     */
    async verifyCode(
      { email, code }: OtpVerify,
      source: string | null,
    ): Promise<{ pin: PinStatus }> {
      await deps.spendSignIn("check", email, source);
      const { userId, sessionId } = await gateway.verifyEmailOtp(email, code);
      const proven = sessionId
        ? await deps.recordPinProof(userId, sessionId).then(
            () => true,
            () => false,
          )
        : false;
      const pin = await deps
        .pinStatus(userId)
        .catch((): PinStatus => ({ ready: false, enabled: false }));
      return { pin: pin.ready ? { ...pin, confirmed: proven } : pin };
    },
    async signInWithPin({ email, pin }: PinSignIn, source: string | null): Promise<void> {
      const token = await deps.checkPin(email, pin, source);
      if (!token) throw new DomainError("PIN_INVALID");
      await gateway.verifyTokenHash(token.tokenHash, token.userId);
    },
    /**
     * The same PIN check for a native client, and so the same lockout: wrong tries are counted per account, whichever
     * client made them. Answered with the session itself instead of cookies. Only for a request `nativePinCaller`
     * accepted.
     */
    async signInWithPinNative(
      { email, pin }: PinSignIn,
      source: string | null,
    ): Promise<NativePinSession> {
      const token = await deps.checkPin(email, pin, source);
      if (!token) throw new DomainError("PIN_INVALID");
      return gateway.exchangeTokenHash(token.tokenHash, token.userId);
    },
    /**
     * Step-up before a PIN is set or changed: a code to the signed-in person's own email (3 per 15 minutes). The
     * address comes from the verified session, never from the request.
     */
    async sendPinStepUpCode(caller: StepUpCaller, captchaToken?: string): Promise<void> {
      if (!caller.email) throw new DomainError("FORBIDDEN");
      await deps.spendPinStepUp(caller.userId, "code");
      await gateway.sendStepUpCode(caller.email, captchaToken);
    },
    /**
     * The code checked by Supabase Auth (5 tries per 15 minutes, counted before the check). Right, and the caller's
     * own: this session (its id from the verified token) may set or change the PIN for 10 minutes.
     */
    async confirmPinStepUpCode(caller: StepUpCaller, code: string): Promise<void> {
      if (!caller.email || !caller.sessionId) throw new DomainError("FORBIDDEN");
      await deps.spendPinStepUp(caller.userId, "confirm");
      const { userId } = await gateway.confirmStepUpCode(caller.email, code);
      if (userId !== caller.userId) throw new DomainError("FORBIDDEN");
      await deps.recordPinProof(caller.userId, caller.sessionId);
    },
    /** Ends this browser's cookie session. */
    async signOut(): Promise<void> {
      await gateway.signOut();
    },
    /**
     * Ends the session of a native client's access token, so its refresh token stops working. Only for a token that
     * `resolveSession` has just verified for this request (`verifiedBearer` in an `authed` route): anything else would
     * send Supabase Auth a logout for whatever string a caller made up.
     */
    async signOutNative(accessToken: string): Promise<void> {
      await gateway.revokeSession(accessToken);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
