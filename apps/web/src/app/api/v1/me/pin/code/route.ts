import { PinStepUpRequestSchema } from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * POST { captchaToken? } → emails the signed-in person a 6-digit code, to confirm it is them before they set or change their PIN
 * (`PUT /me/pin` answers REAUTH_REQUIRED without one). 3 per 15 minutes.
 * The token is the robot check's, when there is a check (GET /auth/check).
 */
export const POST = authed(async ({ request, ctx }) => {
  const { captchaToken } = await readJson(request, PinStepUpRequestSchema, { optional: true });
  return servicesFor(ctx).pin.sendCode(captchaToken);
});
