import { OtpRequestSchema } from "@cellr/domain";
import { clientSource } from "@/server/auth/client-source";
import { open, readJson } from "@/server/http";
import { getAuthService } from "@/server/services";

/** POST { email, captchaToken? } → sends a sign-in code. The token: the robot check's, when there is a check. */
export const POST = open(async ({ request }) => {
  const input = await readJson(request, OtpRequestSchema);
  await (await getAuthService()).requestCode(input, clientSource(request));
  return { ok: true };
});
