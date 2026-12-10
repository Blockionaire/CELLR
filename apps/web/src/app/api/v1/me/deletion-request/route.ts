import { DeleteAccountSchema } from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/** GET → whether my account deletion waits for the privacy ledger ("waiting", "blocked" or null). */
export const GET = authed(async ({ ctx }) => servicesFor(ctx).deletionRequest.mine());

/**
 * POST { email } → registers my account deletion while it cannot be done right now (the privacy ledger is
 * unreachable): it is carried out as soon as it can be. I must type my own email, as for the deletion itself.
 */
export const POST = authed(async ({ request, ctx }) => {
  const { email } = await readJson(request, DeleteAccountSchema);
  return servicesFor(ctx).deletionRequest.register(email);
});

/** DELETE → withdraws my registered account deletion (waiting or blocked). */
export const DELETE = authed(async ({ ctx }) => servicesFor(ctx).deletionRequest.withdraw());
