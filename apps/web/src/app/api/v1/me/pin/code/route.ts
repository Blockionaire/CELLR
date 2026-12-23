import { authed } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * POST → emails the signed-in person a 6-digit code, to confirm it is them before they set or change their PIN
 * (`PUT /me/pin` answers REAUTH_REQUIRED without one). 3 per 15 minutes.
 */
export const POST = authed(async ({ ctx }) => servicesFor(ctx).pin.sendCode());
