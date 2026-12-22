import "server-only";
import { DomainError, isDomainError } from "@cellr/domain";
import { createBearerClient, createCookieClient, type Db } from "./clients";

/**
 * How the session began, as its verified access token says: its Supabase Auth session id, and when its "otp" sign-in
 * happened (the `amr` claim, ISO time). Supabase Auth names an email-code sign-in and a PIN sign-in (a one-time token
 * the server made) both "otp", and keeps that time through every refresh: on its own it proves neither, see
 * `pin_change_allowed` (migration 0083). Null where the token does not say.
 */
export interface SignInFacts {
  sessionId: string | null;
  otpAt: string | null;
}

export interface SessionInfo {
  userId: string;
  email: string | null;
  db: Db;
  via: "cookie" | "bearer";
  signIn: SignInFacts;
}

export function parseBearer(header: string | null | undefined): string | null {
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(header?.trim() ?? "");
  return match?.[1] ?? null;
}

/**
 * The header names the Bearer scheme, well-formed or not. A malformed bearer is still an attempt at token
 * authentication: it signs nobody in and never falls back to the cookie session (see resolveSession). Other schemes
 * (Basic from a password-protected preview, say) are not ours and are ignored.
 */
export function claimsBearer(header: string | null | undefined): boolean {
  // Headers may join repeated fields with commas, including an empty first value. Check each scheme
  // even when punctuation replaces the space after Bearer. Only parseBearer can accept a token.
  return /(?:^|,)\s*Bearer\b/i.test(header ?? "");
}

type Claims =
  | {
      sub?: string;
      email?: string;
      role?: string;
      session_id?: unknown;
      amr?: unknown;
    }
  | null
  | undefined;

/** Only a signed JWT for a real, signed-in user counts — not the publishable key, not an anon token. */
export function userIdFromClaims(claims: Claims): string | null {
  if (!claims?.sub || claims.role !== "authenticated") return null;
  return claims.sub;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The session id and the latest "otp" sign-in time of verified claims; anything malformed reads as unknown. */
export function signInFactsFromClaims(claims: Claims): SignInFacts {
  const sessionId =
    typeof claims?.session_id === "string" && UUID.test(claims.session_id)
      ? claims.session_id
      : null;
  let latest: number | null = null;
  if (Array.isArray(claims?.amr)) {
    for (const entry of claims.amr as unknown[]) {
      if (typeof entry !== "object" || entry === null) continue;
      const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
      if (method !== "otp" || typeof timestamp !== "number" || !Number.isFinite(timestamp))
        continue;
      if (latest === null || timestamp > latest) latest = timestamp;
    }
  }
  return { sessionId, otpAt: latest === null ? null : new Date(latest * 1000).toISOString() };
}

/** An auth server that did not answer (network, 5xx) — as opposed to one that said "this token is bad". */
export function isTransientAuthError(error: {
  name?: string;
  status?: number | undefined;
}): boolean {
  return (
    error.name === "AuthRetryableFetchError" || error.status === 0 || (error.status ?? 0) >= 500
  );
}

type ClaimsResult = {
  data: { claims: Claims & { email?: string } } | null;
  error: { name?: string; status?: number | undefined } | null;
};

/**
 * Reads the verified identity from a token. Never throws for a bad token:
 *  - getClaims() RETURNS an error for most malformed tokens but THROWS for some (e.g. undecodable
 *    base64) — both mean "not signed in", never a 500;
 *  - an auth server that cannot be reached is a retryable INTERNAL error, not a false "signed out".
 */
export async function identify(
  getClaims: () => Promise<ClaimsResult>,
): Promise<{ userId: string; email: string | null; signIn: SignInFacts } | null> {
  let result: ClaimsResult;
  try {
    result = await getClaims();
  } catch {
    return null;
  }
  if (result.error) {
    if (isTransientAuthError(result.error))
      throw new DomainError("INTERNAL", undefined, { retryable: true, cause: result.error });
    return null;
  }
  const claims = result.data?.claims;
  const userId = userIdFromClaims(claims);
  return userId
    ? { userId, email: claims?.email ?? null, signIn: signInFactsFromClaims(claims) }
    : null;
}

/**
 * Resolves who is calling. `getClaims()` verifies the token's signature (locally for asymmetric
 * keys), refreshing an expired cookie session first. Returns null when nobody is signed in.
 *
 * A bearer token is never refreshed here: an expired one simply reads as signed out (401), and the native client
 * renews it with Supabase Auth itself (docs/mobile/NATIVE-AUTH-CONTRACT.md).
 */
export async function resolveSession(request?: Request): Promise<SessionInfo | null> {
  try {
    const header = request?.headers.get("authorization");
    const bearer = parseBearer(header);
    if (bearer) {
      const db = createBearerClient(bearer);
      const who = await identify(() => db.auth.getClaims(bearer));
      return who ? { ...who, db, via: "bearer" } : null;
    }
    // A bearer that does not parse is refused outright. Falling back to the cookie session would let a request the
    // origin check never saw as token-authenticated ride on the browser's session; a native client has none anyway.
    if (claimsBearer(header)) return null;
    const db = await createCookieClient();
    const who = await identify(() => db.auth.getClaims());
    return who ? { ...who, db, via: "cookie" } : null;
  } catch (error) {
    if (isDomainError(error)) throw error;
    throw new DomainError("INTERNAL", undefined, { retryable: true, cause: error });
  }
}
