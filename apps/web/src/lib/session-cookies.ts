/**
 * The Supabase session cookies (`sb-<project>-auth-token`, its chunks `.0`, `.1`… and the sign-in's
 * `-code-verifier`) are written by the server only: `server/db/clients.ts` and the proxy. No code in the browser reads
 * them: there is no browser Supabase client, and `document.cookie` is only written, for the locale, the theme and the
 * cellar view. So they are HttpOnly, and a script on the page (after an XSS) cannot read a token.
 *
 * They are written only where a session is really written: a sign-in, a refresh, a sign-out. Nothing writes a cookie
 * the browser sent back unchanged on its own: a late answer carrying an old request's cookies would otherwise put a
 * signed-out or switched-away session back. A cookie written before it was HttpOnly therefore stays readable by
 * scripts until that session's next real write (at the latest its next refresh, within the hour).
 *
 * Name, path, SameSite and lifetime stay @supabase/ssr's defaults (path "/", Lax, 400 days), so the browser replaces a
 * cookie written before in place and nobody is signed out by the change.
 */

/** Cache-Control for every response that sets or clears a session cookie: no shared or browser cache keeps it. */
export const AUTH_CACHE_CONTROL = "private, no-store";

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function hostnameOf(host: string | null): string | null {
  if (!host) return null;
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

/**
 * Whether the request came over plain http to this machine (`next dev` or `next start` on localhost, the e2e runs).
 * Only then is a session cookie written without Secure. An unknown protocol counts as https, and any other host,
 * a LAN address over http included, gets Secure: a browser then keeps the cookie only over https.
 */
export function isPlainLocal(request: { protocol: string | null; host: string | null }): boolean {
  const protocol = (request.protocol ?? "https")
    .replace(/:$/, "")
    .split(",")[0]!
    .trim()
    .toLowerCase();
  const hostname = hostnameOf(request.host);
  return protocol === "http" && hostname !== null && LOOPBACK_HOSTNAMES.has(hostname);
}

/** The options both writers pass to @supabase/ssr as `cookieOptions`. */
export function sessionCookieOptions(request: { protocol: string | null; host: string | null }) {
  return {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    secure: !isPlainLocal(request),
  } as const;
}

const SESSION_COOKIE = /^sb-.+-auth-token(?:-code-verifier)?(?:\.\d+)?$/;
const CHUNK = /\.\d+$/;

/** `base.0`, `base.1`…: a chunk of a session that takes more than one cookie. */
const isChunkOf = (name: string, base: string) =>
  name.startsWith(`${base}.`) && /^\d+$/.test(name.slice(base.length + 1));

/**
 * @supabase/ssr writes only the chunks of a session whose value changed, so a chunk holding the unchanged end of a
 * session (the user) written before it was HttpOnly would never be written again. When a session IS written (a
 * sign-in or a refresh), this adds every other chunk of that session the request holds, with its value and the same
 * options, so the whole session goes out together and HttpOnly.
 *
 * Those values are this write's own: @supabase/ssr compared its new chunks with exactly `current` and left out only
 * the equal ones, and every chunk of the old session that the new one does not have is in `toSet` as a removal. Only
 * chunks of a chunked write are added (a session in one cookie has no other part). A write that only removes (a
 * sign-out) adds nothing. Without a session write in this request, nothing is written.
 */
export function withEveryChunk<T extends { name: string; value: string }>(
  toSet: readonly T[],
  current: readonly { name: string; value: string }[],
): T[] {
  const named = new Set(toSet.map((cookie) => cookie.name));
  const bases = new Map<string, T>();
  for (const cookie of toSet)
    if (cookie.value !== "" && SESSION_COOKIE.test(cookie.name) && CHUNK.test(cookie.name))
      bases.set(cookie.name.replace(CHUNK, ""), cookie);
  const added: T[] = [];
  for (const [base, sibling] of bases)
    for (const { name, value } of current)
      if (value !== "" && !named.has(name) && isChunkOf(name, base)) {
        added.push({ ...sibling, name, value });
        named.add(name);
      }
  return [...toSet, ...added];
}
