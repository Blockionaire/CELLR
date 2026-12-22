/**
 * The Supabase session cookies (`sb-<project>-auth-token`, its chunks `.0`, `.1`… and the sign-in's
 * `-code-verifier`) are written by the server only: `server/db/clients.ts` and the proxy. No code in the browser reads
 * them: there is no browser Supabase client, and `document.cookie` is only written, for the locale, the theme and the
 * cellar view. So they are HttpOnly, and a script on the page (after an XSS) cannot read a token.
 *
 * Everything else stays @supabase/ssr's default (path "/", SameSite Lax, 400 days), so a cookie written before keeps
 * its name, path and lifetime and the browser replaces it in place: nobody is signed out by the change.
 */
export const SESSION_COOKIE_OPTIONS = {
  path: "/",
  sameSite: "lax",
  httpOnly: true,
} as const;

/** @supabase/ssr's own lifetime for a session cookie, which it sets on every write. */
export const SESSION_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

const SESSION_COOKIE = /^sb-.+-auth-token(?:-code-verifier)?(?:\.\d+)?$/;

/** Set once a browser's session cookies, written before they were HttpOnly, have all been written again. */
export const UPGRADED_MARKER = "cellr-session-httponly";

/**
 * How long the access token must still be valid for the proxy to write the cookies a browser sent back unchanged. A
 * refresh happens within 90 seconds of expiry (auth-js `EXPIRY_MARGIN_MS`): with five minutes left, no request
 * running at the same time refreshes, so the values written are the browser's current ones and a newer session is
 * never overwritten with an older one.
 */
export const UPGRADE_MARGIN_SECONDS = 5 * 60;

export interface UpgradeInput {
  /** The cookies the request carried. */
  sent: readonly { name: string; value: string }[];
  /** The names the response already sets or removes (a refresh in this request). */
  written: ReadonlySet<string>;
  /** Whether Supabase wrote cookies in this request (a refresh, or a broken session cleared). */
  refreshed: boolean;
  /** The access token's `exp` (seconds) after getClaims, or null when no one is signed in. */
  expiresAt: number | null;
  nowSeconds: number;
}

/**
 * Cookies written before they were HttpOnly stay readable by scripts until written again. @supabase/ssr writes only
 * the chunks whose value changed, so a chunk with the unchanged end of the session (the user) would stay readable
 * forever. The proxy therefore writes every session cookie the browser sent again, once, with the same value and
 * HttpOnly, and then sets {@link UPGRADED_MARKER}.
 *
 * Returns what to write: the session cookies again (same value, HttpOnly) and whether to set the marker. Nothing when
 * the marker is there or there is no session cookie. Null when it is not safe in this request (no valid session, or
 * one about to be refreshed): a later request does it, and until then the cookies work as before.
 */
export function sessionCookiesToUpgrade(
  input: UpgradeInput,
): { rewrite: { name: string; value: string }[]; mark: boolean } | null {
  if (input.sent.some((cookie) => cookie.name === UPGRADED_MARKER))
    return { rewrite: [], mark: false };
  const sessionCookies = input.sent.filter((cookie) => SESSION_COOKIE.test(cookie.name));
  if (sessionCookies.length === 0) return { rewrite: [], mark: false };
  if (input.expiresAt === null) return null;
  // After a refresh in this request, a chunk @supabase/ssr did not write has exactly the value it would have written.
  // Without one, the values sent are current only while no other request can be refreshing at the same moment.
  if (!input.refreshed && input.expiresAt - input.nowSeconds <= UPGRADE_MARGIN_SECONDS) return null;
  return {
    rewrite: sessionCookies.filter((cookie) => !input.written.has(cookie.name)),
    mark: true,
  };
}
