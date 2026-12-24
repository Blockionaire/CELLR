import { OtpRequestSchema } from "@cellr/domain";
import { open, readJson } from "@/server/http";
import { getAuthService } from "@/server/services";

/** POST { email, captchaToken? } → sends a 6-digit sign-in code. The token: the robot check's, when there is a check. */
export const POST = open(async ({ request }) => {
  const input = await readJson(request, OtpRequestSchema);
  await (await getAuthService()).requestCode(input);
  return { ok: true };
});
