import { DomainError } from "@cellr/domain";
import { authed, namesBearer, open, verifiedBearer } from "@/server/http";
import { getAuthService } from "@/server/services";

/** A browser ends its cookie session. Origin-checked, like every sign-in route. */
const browser = open(async () => {
  await (await getAuthService()).signOut();
});

/**
 * A native client ends the session of the access token it presents. `authed` verifies the token first, as on every
 * API call. A rejected token is a 401. A malformed header gets the origin check first (403 on failure),
 * then a 401. Neither case can end a cookie session.
 */
const native = authed(async ({ request, ctx }) => {
  const token = verifiedBearer(request, ctx);
  if (!token) throw new DomainError("UNAUTHENTICATED"); // authed resolved this request by its token: never reached
  await (await getAuthService()).signOutNative(token);
});

/**
 * POST → ends this device's session: the browser's cookie session, or, with `Authorization: Bearer`, the session of
 * that access token (a native client). Idempotent: a session that is already gone counts as signed out.
 */
export async function POST(
  request: Request,
  context: { params: Promise<Record<string, never>> },
): Promise<Response> {
  const route = namesBearer(request) ? native : browser;
  return route(request, context);
}
