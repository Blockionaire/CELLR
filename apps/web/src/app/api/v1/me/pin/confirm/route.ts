import { PinStepUpConfirmSchema } from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * POST { code } → checks the code from `POST /me/pin/code`. Right: this session may set or change the PIN for the next
 * 10 minutes; answered with the PIN status (`confirmed: true`). 5 tries per 15 minutes.
 */
export const POST = authed(async ({ request, ctx }) => {
  const { code } = await readJson(request, PinStepUpConfirmSchema);
  return servicesFor(ctx).pin.confirmCode(code);
});
