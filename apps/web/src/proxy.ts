import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { askedLanguage, PAGE_LANGUAGE_HEADER } from "@/i18n/page-language";
import { buildCsp } from "@/lib/csp";
import { getPublicEnv, isDevelopment } from "@/lib/public-env";
import {
  ADMIN_NOT_FOUND_PATH,
  classifyPath,
  refuseAdmin,
  showsWelcome,
  SIGN_IN_PATH,
  WELCOME_PATH,
} from "@/lib/routes";
import { AUTH_CACHE_CONTROL, sessionCookieOptions, withEveryChunk } from "@/lib/session-cookies";
import { getAdminAllowlist } from "@/server/env";

/**
 * Runs before every page request:
 *  1. refreshes the Supabase session cookie when it is about to expire (HttpOnly, Secure but on http localhost, the
 *     whole session written together, and never cached: lib/session-cookies.ts),
 *  2. shows a signed-out visitor the public welcome page at "/", sends them to /sign-in from every other page of the
 *     app (and signed-in people away from it),
 *  3. answers /admin with a real 404 for a signed-in person who is not on the admin allowlist,
 *  4. attaches a fresh nonce-based Content-Security-Policy.
 * (Pages also check the session themselves — the proxy is a first layer, not the only one.)
 */
export async function proxy(request: NextRequest) {
  const env = getPublicEnv();
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp({ nonce, isDev: isDevelopment(), supabaseUrl: env.supabaseUrl });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  // The language a public page is asked for in, for <html lang> (never what the visitor sent under this name). "/" is
  // one of them only as the welcome page, below.
  requestHeaders.delete(PAGE_LANGUAGE_HEADER);
  const language = askedLanguage(request.nextUrl);
  if (language && request.nextUrl.pathname !== "/")
    requestHeaders.set(PAGE_LANGUAGE_HEADER, language);

  let response = NextResponse.next({ request: { headers: requestHeaders } });
  /** The headers @supabase/ssr asks for with a session write, or null when this request wrote no session cookie. */
  let wrote: Record<string, string> | null = null;

  const supabase = createServerClient(env.supabaseUrl, env.supabasePublishableKey, {
    cookieOptions: sessionCookieOptions({
      protocol: request.nextUrl.protocol,
      host: request.nextUrl.host,
    }),
    cookies: {
      getAll: () => request.cookies.getAll(),
      // Only a real session write gets here (a refresh, or a broken session cleared): never the cookies as sent.
      setAll: (cookiesToSet, headers) => {
        const every = withEveryChunk(cookiesToSet, request.cookies.getAll());
        for (const { name, value } of every) request.cookies.set(name, value);
        response = NextResponse.next({ request: { headers: requestHeaders } });
        for (const { name, value, options } of every) response.cookies.set(name, value, options);
        wrote = { ...headers };
      },
    },
  });

  // getClaims() validates the token and refreshes it if needed (writing cookies through setAll).
  // It can throw on a corrupt cookie; that must read as "signed out", never take the whole site down.
  let signedIn = false;
  let userId: string | null = null;
  try {
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub) && data?.claims?.role === "authenticated";
    userId = signedIn ? String(data!.claims.sub) : null;
  } catch {
    signedIn = false;
  }

  /** The answer as it leaves: the session cookies written above (if any), never cached, and the CSP. */
  const finish = <R extends NextResponse>(answer: R): R => {
    if (answer !== response)
      for (const cookie of response.cookies.getAll()) answer.cookies.set(cookie);
    if (wrote) {
      for (const [key, value] of Object.entries(wrote)) answer.headers.set(key, value);
      answer.headers.set("Cache-Control", AUTH_CACHE_CONTROL);
    }
    answer.headers.set("Content-Security-Policy", csp);
    return answer;
  };

  const { pathname, search } = request.nextUrl;
  const kind = classifyPath(pathname);
  // The front door, signed out: the welcome page, under the address "/" (it reads no session and no database).
  if (showsWelcome(pathname, request.method, signedIn)) {
    if (language) requestHeaders.set(PAGE_LANGUAGE_HEADER, language);
    return finish(
      NextResponse.rewrite(new URL(WELCOME_PATH + search, request.url), {
        request: { headers: requestHeaders },
      }),
    ); // carries a cleared session too
  }

  let redirectTo: URL | null = null;
  if (pathname === WELCOME_PATH) {
    redirectTo = new URL("/" + search, request.url); // it has no address of its own
  } else if (kind === "protected" && !signedIn) {
    redirectTo = new URL(SIGN_IN_PATH, request.url);
    if (pathname !== "/") redirectTo.searchParams.set("next", pathname + search);
  } else if (kind === "auth-only" && signedIn) {
    redirectTo = new URL("/", request.url);
  }

  // The admin pages refuse non-admins themselves, but under the root loading boundary their notFound() comes after a
  // 200 has been streamed. Decide the status here instead: the request is rewritten to a path no route matches, so
  // the answer is the app's ordinary not-found page with a real 404. (Admins still pass every check in the pages.)
  if (!redirectTo && refuseAdmin(pathname, userId, getAdminAllowlist())) {
    // a page is shown the not-found page; anything else (a form post, a server action) gets an empty 404
    const page = request.method === "GET" || request.method === "HEAD";
    const notFound = page
      ? NextResponse.rewrite(new URL(ADMIN_NOT_FOUND_PATH, request.url), {
          request: { headers: requestHeaders },
        })
      : new NextResponse(null, { status: 404 });
    return finish(notFound); // keeps a refreshed session
  }

  if (redirectTo) return finish(NextResponse.redirect(redirectTo)); // keeps a refreshed session

  return finish(response);
}

export const config = {
  // Everything except API routes (they authenticate themselves), build assets, PWA files (the CELLR app's and the
  // CELLR Admin app's manifests are public: names and icons, no data), what search engines ask for (robots.txt and
  // the sitemap: public addresses only), the public logo and the on-device OCR files (static; they carry their own
  // worker policy, see next.config.ts).
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|icon|apple-icon|manifest.webmanifest|admin\\.webmanifest|robots\\.txt$|sitemap\\.xml$|sw.js|offline.html|icons/|brand/|splash/|ocr/).*)",
  ],
};
