import { bearerToken, open } from "@/server/http";
import { getAuthService } from "@/server/services";

/**
 * POST → ends this device's session: the browser's cookie session, or, with `Authorization: Bearer`, the session of
 * that access token (a native client). Idempotent: a session that is already gone counts as signed out.
 */
export const POST = open(async ({ request }) => {
  await (await getAuthService()).signOut(bearerToken(request));
});
