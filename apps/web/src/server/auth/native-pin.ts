import "server-only";
import { DomainError, NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE } from "@cellr/domain";

/**
 * Headers that make a request a browser's. A browser sends `Origin` on every POST, same-origin ones included, and
 * `Sec-Fetch-*` on every request; `Cookie` and `Authorization` are what a session would ride on. A native client
 * (React Native's fetch with `credentials: "omit"`) sends none of them.
 */
const BROWSER_HEADERS = ["origin", "cookie", "sec-fetch-site", "sec-fetch-mode", "authorization"];

/**
 * Does this request to `POST /api/v1/auth/pin` ask for the native flow (the session in the body), and may it?
 *
 * - No `x-cellr-client` header: false. The browser flow, unchanged: origin-checked, the session in cookies.
 * - The header, saying `native`, on a request that carries none of the browser's headers: true.
 * - The header on anything else (another value, or with an Origin, a Cookie, Sec-Fetch-*, or a bearer): FORBIDDEN,
 *   before the body is read or any PIN is checked.
 *
 * Why this is enough to keep the tokens out of a web page: the header is not CORS-safelisted, so a page on another
 * site cannot send it without a preflight, and CELLR answers no preflight with `Access-Control-Allow-*` (it has no
 * CORS at all). A page on CELLR's own origin could send it, but its request carries an Origin and is refused, so a
 * session never lands in a script's hands through this route. A caller outside a browser can send anything, but such
 * a caller could always forge an Origin for the browser flow too: what it can try is the same, the same number of
 * times (contract S4).
 */
export function nativePinCaller(request: Request): boolean {
  const claimed = request.headers.get(NATIVE_CLIENT_HEADER);
  if (claimed === null) return false;
  if (claimed !== NATIVE_CLIENT_VALUE) throw new DomainError("FORBIDDEN");
  if (BROWSER_HEADERS.some((name) => request.headers.has(name))) throw new DomainError("FORBIDDEN");
  return true;
}
