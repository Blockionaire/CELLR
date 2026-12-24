import { OtpVerifySchema } from "@cellr/domain";
import { clientSource } from "@/server/auth/client-source";
import { open, readJson } from "@/server/http";
import { getAuthService } from "@/server/services";

/** POST { email, code } → verifies the code and starts the session (cookies); says whether a PIN is set. */
export const POST = open(async ({ request }) => {
  const input = await readJson(request, OtpVerifySchema);
  const { pin } = await (await getAuthService()).verifyCode(input, clientSource(request));
  return { ok: true, pin };
});
