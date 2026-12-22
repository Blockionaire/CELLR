import { DeleteAccountSchema, UpdateProfileSchema } from "@cellr/domain";
import { authed, readJson, verifiedBearer } from "@/server/http";
import { getAuthService, servicesFor } from "@/server/services";

/** GET → who am I, my households, which one is active, and my AI consent (`aiConsent`, mine alone). */
export const GET = authed(async ({ ctx }) => servicesFor(ctx).households.me());

/**
 * PATCH { displayName?, locale?, aiConsent?, aiConsentVersion? } → update my profile. `aiConsent: true` with the
 * version of the consent text I was shown records my consent to send label data to the AI provider (409 when that
 * text is no longer the current one); `aiConsent: false` withdraws it.
 */
export const PATCH = authed(async ({ request, ctx }) => {
  const patch = await readJson(request, UpdateProfileSchema);
  return servicesFor(ctx).households.updateProfile(patch);
});

/** DELETE { email } → deletes my account. I must type my own email; households only I was in go with me. */
export const DELETE = authed(async ({ request, ctx }) => {
  const { email } = await readJson(request, DeleteAccountSchema);
  await servicesFor(ctx).account.delete(email);
  // The sign-in is gone but the session cookie would still pass for a while: clear it, so the next page is the
  // sign-in page and not a half-empty app. A native caller's token session is ended instead of cookies it never had.
  // Best effort: the account is already deleted (which removes its sessions in Supabase Auth too), so if this fails
  // there is nothing to undo.
  const token = verifiedBearer(request, ctx);
  try {
    const auth = await getAuthService();
    if (token) await auth.signOutNative(token);
    else await auth.signOut();
  } catch {
    // Even initialising the sign-out service can fail after deletion has succeeded.
  }
});
