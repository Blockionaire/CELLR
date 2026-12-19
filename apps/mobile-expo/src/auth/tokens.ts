/**
 * What the client keeps of a Supabase session: exactly the fields the contract names (§3.2). Never the whole
 * supabase-js session object (with the user object it can approach the Keychain's historical value limit).
 */
export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  /** When the access token expires, in seconds since the epoch (the JWT's `exp`). */
  expiresAt: number;
  userId: string;
}

/** There is no session on this device. */
export class SignedOutError extends Error {
  constructor() {
    super("Not signed in.");
    this.name = "SignedOutError";
  }
}

/** Supabase Auth refused to renew the session: it is over, and the device has been wiped. */
export class SessionEndedError extends Error {
  constructor() {
    super("The session has ended.");
    this.name = "SessionEndedError";
  }
}

/** Why a renewal failed, as the session manager needs to know it (contract §3.4). */
export class RenewalError extends Error {
  /**
   * `refused`: Auth answered with a 4xx; the session is over. `unavailable`: no answer, a 5xx or a rate limit; the
   * tokens are kept and the client shows offline.
   */
  readonly kind: "refused" | "unavailable";
  constructor(kind: "refused" | "unavailable") {
    super(kind === "refused" ? "Renewal was refused." : "Renewal is unavailable right now.");
    this.name = "RenewalError";
    this.kind = kind;
  }
}
