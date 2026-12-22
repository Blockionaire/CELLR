import { NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE, NativePinSessionSchema } from "@cellr/domain";
import { deadline, readJsonWithin, REQUEST_TIMEOUT_MS, type Fetch } from "../api/client";
import { SignInError } from "./auth-errors";
import type { TokenSet } from "./tokens";

/**
 * SIGN-IN WITH THE PIN (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.1.1, server change S4).
 *
 * `POST /api/v1/auth/pin` with `{ email, pin }` and `x-cellr-client: native`, and nothing a browser would send: no
 * cookie (`credentials: "omit"`), no `Authorization`, no `Origin` (the native fetch sends none). The server then
 * answers the session in the body, `{ access_token, refresh_token, expires_at }`, instead of in cookies.
 *
 * The answer is turned into the same TokenSet the e-mail code gives (supabase-gateway.ts), and the caller hands it to
 * `SessionManager.adopt` exactly as it does a code session: the Keychain first, then the app. Supabase Auth renews it
 * from then on, like any other session.
 *
 * The PIN is sent once and kept nowhere: not here, not in the session, not in any cache. Wrong tries are counted by
 * the server per account (five and the PIN is off, whichever client made them); this client never retries a PIN by
 * itself.
 *
 * The whole answer, its body included, comes within the deadline (`readJsonWithin`): Expo's fetch resolves when the
 * headers are in, and a body that never comes is "not reached", never a wait without end. `signal` lets the caller
 * give up on it (a newer sign-in attempt, or the screen going away).
 */
export type PinSignIn = (
  email: string,
  pin: string,
  options?: { signal?: AbortSignal },
) => Promise<TokenSet>;

/** Which person an access token is for: the JWT's `sub`. Read, not verified: the server verifies every call. */
export function subjectOf(accessToken: string): string | null {
  const payload = accessToken.split(".")[1];
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(decodeBase64Url(payload));
    const sub = (claims as { sub?: unknown } | null)?.sub;
    return typeof sub === "string" && sub.length > 0 ? sub : null;
  } catch {
    return null;
  }
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64url to text, without relying on `atob` or `Buffer` being there. Throws on anything that is not base64url. */
function decodeBase64Url(input: string): string {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*$/.test(b64) || b64.length % 4 === 1) throw new Error("not base64url");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of b64) {
    buffer = (buffer << 6) | BASE64.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  // One character per byte: claims that are not ASCII (a name, say) come out garbled but still parse as JSON, and the
  // one claim read here, `sub`, is a UUID. This avoids TextDecoder, which Hermes does not promise.
  return String.fromCharCode(...bytes);
}

export function createPinSignIn(options: {
  /** The environment's origin, fixed at build time. */
  baseUrl: string;
  fetch?: Fetch;
  timeoutMs?: number;
}): PinSignIn {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  return async (email, pin, call) => {
    const { signal, done } = deadline(timeoutMs, call?.signal);
    let status: number;
    let body: unknown = null;
    try {
      const response = await doFetch(`${options.baseUrl}/api/v1/auth/pin`, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          [NATIVE_CLIENT_HEADER]: NATIVE_CLIENT_VALUE,
        },
        // No cookie is ever sent or stored (protocol T9); the server refuses the native branch if one comes.
        credentials: "omit",
        signal,
        body: JSON.stringify({ email, pin }),
      });
      status = response.status;
      try {
        body = await readJsonWithin(response, signal);
      } catch (error) {
        if (signal.aborted) throw error; // the deadline, or the caller gave up: not reached
        body = null; // a body that is not JSON
      }
    } catch {
      throw new SignInError("NETWORK");
    } finally {
      done();
    }

    if (status >= 200 && status < 300) {
      const session = NativePinSessionSchema.safeParse(body);
      const userId = session.success ? subjectOf(session.data.access_token) : null;
      if (!session.success || !userId) throw new SignInError("INTERNAL");
      return {
        accessToken: session.data.access_token,
        refreshToken: session.data.refresh_token,
        expiresAt: session.data.expires_at,
        userId,
      };
    }
    const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
    if (status === 429 || code === "RATE_LIMITED") throw new SignInError("RATE_LIMITED");
    // A wrong PIN, no PIN for that address, an unknown address and a PIN switched off look the same, on purpose.
    if (code === "PIN_INVALID") throw new SignInError("PIN_INVALID");
    // 403 would mean this client sent something a browser sends: a bug here, not the person's mistake.
    throw new SignInError("INTERNAL");
  };
}
