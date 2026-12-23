import "server-only";
import { cookies } from "next/headers";

/**
 * Which requests wrote a Supabase session cookie (a sign-in, a refresh, a sign-out), keyed by the request's own cookie
 * store, which `cookies()` answers with the same object for the whole request. `createCookieClient` notes a write;
 * the route wrappers (server/http.ts) then send that answer as `private, no-store`, an image's too, so no cache ever
 * keeps an answer that carries a session cookie.
 */
const written = new WeakSet<object>();

export function noteSessionWrite(store: object): void {
  written.add(store);
}

/** Whether this request wrote a session cookie. False outside a request (nothing to write to). */
export async function sessionWrittenThisRequest(): Promise<boolean> {
  try {
    return written.has(await cookies());
  } catch {
    return false;
  }
}
