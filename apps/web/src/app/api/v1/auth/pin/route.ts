import { PinSignInSchema } from "@cellr/domain";
import { nativePinCaller } from "@/server/auth/native-pin";
import { errorResponse, jsonResponse, open, readJson } from "@/server/http";
import { getAuthService } from "@/server/services";

/** POST { email, pin } → signs in with the PIN instead of an emailed code (cookies). */
const browser = open(async ({ request }) => {
  const input = await readJson(request, PinSignInSchema);
  await (await getAuthService()).signInWithPin(input);
  return { ok: true };
});

/**
 * The same for a native client (`x-cellr-client: native`, see `nativePinCaller`): the same PIN check and lockout,
 * answered with `{ access_token, refresh_token, expires_at }` in the body (no-store) and never with a cookie.
 */
async function native(request: Request): Promise<Response> {
  try {
    const input = await readJson(request, PinSignInSchema);
    return jsonResponse(await (await getAuthService()).signInWithPinNative(input));
  } catch (error) {
    return errorResponse(error);
  }
}

export const POST: typeof browser = async (request, context) => {
  let isNative: boolean;
  try {
    isNative = nativePinCaller(request);
  } catch (error) {
    return errorResponse(error);
  }
  return isNative ? native(request) : browser(request, context);
};
